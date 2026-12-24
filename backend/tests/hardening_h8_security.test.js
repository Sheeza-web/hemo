import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
let adminToken;
const createdUserIds = [];
const createdRequestIds = [];

async function requestJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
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
  assert.equal(loginRes.status, 200);
  adminToken = loginRes.data.token;
});

after(async () => {
  if (createdRequestIds.length > 0) {
    await pool.query(
      `DELETE FROM blood_requests WHERE id IN (${createdRequestIds.map(() => "?").join(",")})`,
      createdRequestIds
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

describe("H8 Security, Negative & IDOR Test Suite", () => {
  it("SEC-01 (NFR-09): rejects expired JWTs with 401", async () => {
    const expiredToken = jwt.sign(
      { sub: 1, email: "admin@hemo.local" },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );
    const res = await requestJson("/api/auth/me", {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(res.status, 401);
  });

  it("SEC-02 (NFR-10): blocks suspended users from accessing protected routes and logging in", async () => {
    const email = `h8_susp_${Date.now()}@hemo.test`;
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Suspended Candidate",
        email,
        phone: `0304${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
      },
    });
    assert.equal(reg.status, 201);
    const userId = reg.data.user.id;
    const token = reg.data.token;
    createdUserIds.push(userId);

    // Admin suspends user
    const susp = await requestJson(`/api/admin/users/${userId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { action: "suspend" },
    });
    assert.equal(susp.status, 200);

    // Existing JWT must be rejected
    const meRes = await requestJson("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 403);

    // Re-login must be rejected
    const loginRes = await requestJson("/api/auth/login", {
      method: "POST",
      body: { email, password: "StrongPassword#1" },
    });
    assert.equal(loginRes.status, 403);
  });

  it("IDOR-01 (NFR-12): prevents user B from mutating user A's blood request status", async () => {
    const regA = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Patient A",
        email: `h8_a_${Date.now()}@hemo.test`,
        phone: `0305${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
      },
    });
    const regB = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Patient B",
        email: `h8_b_${Date.now()}@hemo.test`,
        phone: `0306${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
      },
    });
    assert.equal(regA.status, 201);
    assert.equal(regB.status, 201);
    createdUserIds.push(regA.data.user.id, regB.data.user.id);

    const createReq = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${regA.data.token}` },
      body: {
        blood_group: "A+",
        units_needed: 1,
        urgency: "Normal",
        area_name: "Peshawar Test Area",
        notes: "Legitimate request for IDOR test",
      },
    });
    assert.equal(createReq.status, 201);
    const reqId = createReq.data.request.id;
    createdRequestIds.push(reqId);

    // User B tries to cancel User A's request
    const attack = await requestJson(`/api/requests/${reqId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${regB.data.token}` },
      body: { status: "Cancelled" },
    });
    assert.ok(
      attack.status === 403 || attack.status === 404,
      `Expected 403 or 404 for cross-user mutation, got ${attack.status}`
    );
  });

  it("NEG-01 (FR-08): rejects invalid blood group and invalid units_needed", async () => {
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Invalid Input User",
        email: `h8_inv_${Date.now()}@hemo.test`,
        phone: `0307${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
      },
    });
    assert.equal(reg.status, 201);
    createdUserIds.push(reg.data.user.id);

    const badGroup = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${reg.data.token}` },
      body: {
        blood_group: "Z+",
        units_needed: 1,
        urgency: "Normal",
        area_name: "Nowhere",
      },
    });
    assert.equal(badGroup.status, 400);

    const badUnits = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${reg.data.token}` },
      body: {
        blood_group: "O+",
        units_needed: 0,
        urgency: "Normal",
        area_name: "Nowhere",
      },
    });
    assert.equal(badUnits.status, 400);
  });

  it("SEC-03 (NFR-11): rejects oversized JSON payload (> 1mb) with 413", async () => {
    const oversizedNotes = "A".repeat(1024 * 1024 + 1024);
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "a@b.com", password: oversizedNotes }),
    });
    assert.equal(res.status, 413);
  });

  it("SEC-04 (NFR-11): stores XSS payload as inert JSON string without executing or crashing", async () => {
    const xssName = "<script>alert('xss')</script>";
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: xssName,
        email: `h8_xss_${Date.now()}@hemo.test`,
        phone: `0308${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
      },
    });
    assert.equal(reg.status, 201);
    createdUserIds.push(reg.data.user.id);
    assert.equal(reg.data.user.name, xssName);
  });
});
