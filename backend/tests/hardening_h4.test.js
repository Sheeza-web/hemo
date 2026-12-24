import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
let adminToken;
const createdUserIds = [];
const createdOrgIds = [];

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

  const loginRes = await requestJson("/api/auth/login", {
    method: "POST",
    body: {
      email: "admin@hemo.local",
      password: "HemoAdmin#2026!",
    },
  });
  assert.equal(loginRes.status, 200, "Admin login should succeed");
  adminToken = loginRes.data.token;
});

after(async () => {
  if (createdOrgIds.length > 0) {
    await pool.query(
      `DELETE FROM organizations WHERE id IN (${createdOrgIds.map(() => "?").join(",")})`,
      createdOrgIds
    );
  }
  if (createdUserIds.length > 0) {
    await pool.query(
      `DELETE FROM users WHERE id IN (${createdUserIds.map(() => "?").join(",")})`,
      createdUserIds
    );
  }
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

describe("H4 Credential Lifecycle & Account Recovery", () => {
  it("rejects weak passwords during registration", async () => {
    const weakPasswords = ["12345678", "password", "lowercase1"];
    for (const pwd of weakPasswords) {
      const res = await requestJson("/api/auth/register", {
        method: "POST",
        body: {
          name: "Weak Pwd User",
          email: `weak_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@hemo.test`,
          phone: `0300${Math.floor(1000000 + Math.random() * 8999999)}`,
          password: pwd,
        },
      });
      assert.equal(
        res.status,
        400,
        `Expected 400 for weak password "${pwd}", got ${res.status}`
      );
      assert.equal(res.data.success, false);
    }
  });

  it("locks account after 5 failed login attempts (423 ACCOUNT_LOCKED)", async () => {
    const email = `lockout_${Date.now()}@hemo.test`;
    const regRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Lockout Test User",
        email,
        phone: `0301${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
      },
    });
    assert.equal(regRes.status, 201);
    createdUserIds.push(regRes.data.user.id);

    for (let i = 0; i < 4; i += 1) {
      const badRes = await requestJson("/api/auth/login", {
        method: "POST",
        body: { email, password: "WrongPassword#1" },
      });
      assert.equal(badRes.status, 401, `Attempt ${i + 1} should return 401`);
    }

    const fifthRes = await requestJson("/api/auth/login", {
      method: "POST",
      body: { email, password: "WrongPassword#1" },
    });
    assert.equal(fifthRes.status, 423, "5th failed attempt should lock with 423");
    assert.equal(fifthRes.data.code, "ACCOUNT_LOCKED");

    const lockedRes = await requestJson("/api/auth/login", {
      method: "POST",
      body: { email, password: "StrongPassword#1" },
    });
    assert.equal(lockedRes.status, 423);
    assert.equal(lockedRes.data.code, "ACCOUNT_LOCKED");
  });

  it("supports admin password reset, forced change on login, and clearing flag via change-password", async () => {
    const email = `reset_${Date.now()}@hemo.test`;
    const regRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Reset Test User",
        email,
        phone: `0302${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "OriginalPassword#1",
      },
    });
    assert.equal(regRes.status, 201);
    const userId = regRes.data.user.id;
    createdUserIds.push(userId);

    const resetRes = await requestJson(`/api/admin/users/${userId}/reset-password`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.success, true);
    assert.ok(
      typeof resetRes.data.temporary_password === "string" &&
        resetRes.data.temporary_password.length >= 8,
      "Should return a temporary_password"
    );

    const tempLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: { email, password: resetRes.data.temporary_password },
    });
    assert.equal(tempLogin.status, 200);
    assert.equal(tempLogin.data.user.must_change_password, true);

    const changeRes = await requestJson("/api/auth/change-password", {
      method: "POST",
      headers: { Authorization: `Bearer ${tempLogin.data.token}` },
      body: {
        current_password: resetRes.data.temporary_password,
        new_password: "NewSecurePassword#2",
      },
    });
    assert.equal(changeRes.status, 200);
    assert.equal(changeRes.data.user.must_change_password, false);

    const finalLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: { email, password: "NewSecurePassword#2" },
    });
    assert.equal(finalLogin.status, 200);
    assert.equal(finalLogin.data.user.must_change_password, false);
  });

  it("forces password change for newly created organization staff accounts", async () => {
    const staffEmail = `orgstaff_${Date.now()}@hemo.test`;
    const staffPassword = "StaffInitPassword#1";
    const orgRes = await requestJson("/api/admin/organizations", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: `H4 Test Hospital ${Date.now()}`,
        type: "hospital",
        registration_number: `REG-H4-${Date.now()}`,
        status: "verified",
        facility_name: "H4 Test Wing",
        facility_area: "Peshawar",
        staff_email: staffEmail,
        staff_password: staffPassword,
      },
    });
    assert.equal(orgRes.status, 201);
    createdOrgIds.push(orgRes.data.organization.id);
    if (orgRes.data.staff_user?.id) {
      createdUserIds.push(orgRes.data.staff_user.id);
    }

    const loginRes = await requestJson("/api/auth/login", {
      method: "POST",
      body: { email: staffEmail, password: staffPassword },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.user.must_change_password, true);
    if (!createdUserIds.includes(loginRes.data.user.id)) {
      createdUserIds.push(loginRes.data.user.id);
    }
  });
});
