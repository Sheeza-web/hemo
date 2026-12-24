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

describe("Notifications & Accept/Decline (Module 07)", () => {
  it("delivers match_alert notifications, enforces Accepted vs Confirmed separation, blocks duplicate responses, and rejects cancelled requests", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Notif Patient",
        email: `notif.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const patToken = patRes.data.token;
    createdUserIds.push(patRes.data.user.id);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patRes.data.user.id,
    ]);

    const donorRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Notif Donor",
        email: `notif.donor.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        area_name: "Saddar, Peshawar",
      },
    });
    const donorToken = donorRes.data.token;
    createdUserIds.push(donorRes.data.user.id);

    // Admin verifies donor so they pass default verification filter
    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    await requestJson(
      `/api/admin/donors/${donorRes.data.user.donor_profile.id}/verify`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminLogin.data.token}` },
        body: { is_verified: true },
      }
    );

    // Create request (auto-matching runs inside POST /api/requests)
    const reqCreate = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "O-",
        units_needed: 1,
        urgency: "Critical",
        area_name: "Peshawar",
      },
    });
    const reqId = reqCreate.data.request.id;

    // Donor sees match_alert notification & match invitation
    const donorNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    assert.equal(donorNotifs.status, 200);
    assert.ok(donorNotifs.data.notifications.some((n) => n.type === "match_alert"));
    const match = donorNotifs.data.matches.find((m) => m.request_id === reqId);
    assert.ok(match);
    assert.equal(match.response, "Pending");

    // Donor accepts -> donation_status is 'Scheduled' (NOT 'Confirmed')
    const acceptRes = await requestJson(
      `/api/notifications/matches/${match.donor_request_id}/respond`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${donorToken}` },
        body: { response: "Accepted" },
      }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.data.match.response, "Accepted");
    assert.equal(acceptRes.data.match.donation_status, "Scheduled");

    // Duplicate response blocked with 409
    const dupRes = await requestJson(
      `/api/notifications/matches/${match.donor_request_id}/respond`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${donorToken}` },
        body: { response: "Declined" },
      }
    );
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.data.code, "ALREADY_RESPONDED");

    // Patient receives donor_accepted notification and can confirm donation
    const patNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.ok(patNotifs.data.notifications.some((n) => n.type === "donor_accepted"));

    const confirmRes = await requestJson(
      `/api/notifications/matches/${match.donor_request_id}/confirm`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${patToken}` },
      }
    );
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.match.donation_status, "Confirmed");

    // Mark all read for patient
    const readAll = await requestJson("/api/notifications/read-all", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(readAll.status, 200);

    // Reset cooldown from the confirmed donation above before testing cancelled-request guard on req2
    await pool.execute(
      "UPDATE donor_profiles SET last_donated_at = NULL WHERE id = ?",
      [donorRes.data.user.donor_profile.id]
    );

    // Cancelled request rejects pending match response with 409 REQUEST_INACTIVE
    const req2 = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { blood_group: "O-", units_needed: 1, urgency: "Critical" },
    });
    const donorNotifs2 = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    const match2 = donorNotifs2.data.matches.find(
      (m) => m.request_id === req2.data.request.id
    );

    await requestJson(`/api/requests/${req2.data.request.id}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { status: "Cancelled" },
    });

    const inactiveRes = await requestJson(
      `/api/notifications/matches/${match2.donor_request_id}/respond`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${donorToken}` },
        body: { response: "Accepted" },
      }
    );
    assert.equal(inactiveRes.status, 409);
    assert.equal(inactiveRes.data.code, "REQUEST_INACTIVE");
  });
});
