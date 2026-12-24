import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
const createdUserIds = [];

async function requestJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

before(async () => {
  const { app } = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (createdUserIds.length > 0) {
    await pool.query(
      `DELETE FROM users WHERE id IN (${createdUserIds.map(() => "?").join(",")})`,
      createdUserIds
    );
  }
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

describe("Auth & RBAC (Module 02)", () => {
  it("rejects unauthenticated access to /api/auth/me", async () => {
    const res = await requestJson("/api/auth/me");
    assert.equal(res.status, 401);
    assert.equal(res.data.success, false);
  });

  it("blocks public self-registration for hospital, blood_bank, ngo, and admin", async () => {
    for (const role of ["hospital", "blood_bank", "ngo", "admin"]) {
      const res = await requestJson("/api/auth/register", {
        method: "POST",
        body: {
          name: "Blocked Org",
          email: `blocked.${role}.${Date.now()}@hemo.test`,
          password: "StrongPassword#123",
          role,
        },
      });
      assert.equal(res.status, 403, `Expected 403 for role ${role}`);
      assert.equal(res.data.success, false);
    }
  });

  it("registers a patient, issues JWT, and returns context on /api/auth/me", async () => {
    const email = `patient.${Date.now()}@hemo.test`;
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Test Patient",
        email,
        phone: "03001239988",
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.success, true);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.active_mode, "patient");
    assert.equal(reg.data.user.is_admin, false);
    createdUserIds.push(reg.data.user.id);

    const me = await requestJson("/api/auth/me", {
      headers: { Authorization: `Bearer ${reg.data.token}` },
    });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, email);

    // Non-admin must be denied admin ping
    const adminPing = await requestJson("/api/admin/ping", {
      headers: { Authorization: `Bearer ${reg.data.token}` },
    });
    assert.equal(adminPing.status, 403);
  });

  it("registers a donor with blood_group and optional coordinates, and supports identifier login", async () => {
    const email = `donor.${Date.now()}@hemo.test`;
    const phone = `0301${String(Date.now()).slice(-7)}`;
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Test Donor",
        email,
        phone,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        area_name: "University Town, Peshawar",
        latitude: 34.0086,
        longitude: 71.4981,
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.has_donor_profile, true);
    assert.equal(reg.data.user.donor_profile.blood_group, "O-");
    createdUserIds.push(reg.data.user.id);

    const loginByPhone = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: phone,
        password: "StrongPassword#123",
      },
    });
    assert.equal(loginByPhone.status, 200);
    assert.ok(loginByPhone.data.token);
    assert.equal(loginByPhone.data.user.id, reg.data.user.id);
  });

  it("allows seeded admin login and grants access to /api/admin/ping", async () => {
    const login = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.is_admin, true);

    const adminPing = await requestJson("/api/admin/ping", {
      headers: { Authorization: `Bearer ${login.data.token}` },
    });
    assert.equal(adminPing.status, 200);
    assert.equal(adminPing.data.success, true);
  });
});
