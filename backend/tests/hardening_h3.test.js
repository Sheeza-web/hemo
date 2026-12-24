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

describe("Hardening H3 — Request Trust & Abuse Control", () => {
  it("blocks duplicate requests, enforces open-request cap (3), gates unverified requests until hospital/admin confirmation, and supports admin moderation", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "H3 Patient",
        email: `h3.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const patToken = patRes.data.token;
    createdUserIds.push(patRes.data.user.id);

    const donorRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "H3 Donor",
        email: `h3.donor.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        area_name: "Peshawar",
      },
    });
    const donorToken = donorRes.data.token;
    createdUserIds.push(donorRes.data.user.id);

    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    const adminToken = adminLogin.data.token;

    await requestJson(
      `/api/admin/donors/${donorRes.data.user.donor_profile.id}/verify`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { is_verified: true },
      }
    );

    const facRes = await requestJson("/api/requests/facilities", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    const lrhId = facRes.data.facilities.find((f) =>
      f.name.includes("Lady Reading")
    ).id;

    // 1. Unverified patient creates Urgent request -> pending_hospital, 0 donors notified yet
    const req1 = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "O-",
        units_needed: 1,
        urgency: "Urgent",
        facility_id: lrhId,
      },
    });
    assert.equal(req1.status, 201);
    assert.equal(req1.data.request.verification_status, "pending_hospital");
    assert.equal(req1.data.matching.awaiting_verification, true);
    assert.equal(req1.data.matching.notified_count, 0);

    // 2. Duplicate request (same patient + O- + same facility within 12h) -> 409 DUPLICATE_REQUEST
    const dup = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "O-",
        units_needed: 2,
        urgency: "Urgent",
        facility_id: lrhId,
      },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, "DUPLICATE_REQUEST");

    // 3. Hospital staff confirms req1 -> now verified and notifies donors
    const hospLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "lrh.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    const confirmRes = await requestJson(
      `/api/hospital/requests/${req1.data.request.id}/confirm`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${hospLogin.data.token}` },
      }
    );
    assert.equal(confirmRes.status, 200);
    assert.ok(confirmRes.data.matching.notified_count >= 1);

    const donorNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    assert.ok(
      donorNotifs.data.matches.some((m) => m.request_id === req1.data.request.id)
    );

    // 4. Open request cap (max 3 Active requests per regular user)
    const req2 = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { blood_group: "A+", units_needed: 1, urgency: "Normal", area_name: "Area 2" },
    });
    assert.equal(req2.status, 201);

    const req3 = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { blood_group: "B+", units_needed: 1, urgency: "Normal", area_name: "Area 3" },
    });
    assert.equal(req3.status, 201);

    const req4Blocked = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { blood_group: "AB+", units_needed: 1, urgency: "Normal", area_name: "Area 4" },
    });
    assert.equal(req4Blocked.status, 429);
    assert.equal(req4Blocked.data.code, "OPEN_REQUEST_LIMIT_REACHED");

    // 5. Admin flags & closes abusive request and suspends user
    const flagRes = await requestJson(
      `/api/admin/requests/${req3.data.request.id}/moderate`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { action: "flag", reason: "Abuse test", suspend_user: true },
      }
    );
    assert.equal(flagRes.status, 200);

    const suspendedMe = await requestJson("/api/auth/me", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(suspendedMe.status, 403);
  });
});
