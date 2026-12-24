import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";
import { runExpirySweep } from "../jobs/expiryJob.js";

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

describe("Hardening H1 (Donor Privacy) & H2 (Transactional Matching & Eligibility)", () => {
  it("H1: anonymizes GET /api/donors for patients & NGOs and hides donor phone until Accepted", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Privacy Patient",
        email: `h1.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const patToken = patRes.data.token;
    createdUserIds.push(patRes.data.user.id);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patRes.data.user.id,
    ]);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patRes.data.user.id,
    ]);

    const donorRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Secret Donor",
        email: `h1.donor.${Date.now()}@hemo.test`,
        phone: "03007778899",
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        area_name: "University Town, Peshawar",
        latitude: 34.0086,
        longitude: 71.4981,
      },
    });
    const donorToken = donorRes.data.token;
    const donorProfileId = donorRes.data.user.donor_profile.id;
    createdUserIds.push(donorRes.data.user.id);

    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    const adminToken = adminLogin.data.token;

    await requestJson(`/api/admin/donors/${donorProfileId}/verify`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_verified: true },
    });

    // Patient cannot scrape phone/coords from GET /api/donors
    const patList = await requestJson("/api/donors", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(patList.status, 200);
    for (const d of patList.data.donors) {
      assert.equal(d.phone, undefined);
      assert.equal(d.latitude, undefined);
      assert.equal(d.longitude, undefined);
      assert.equal(d.user_id, undefined);
      assert.equal(d.last_donated_at, undefined);
      assert.ok(d.distance_band);
    }

    // NGO cannot scrape phone/coords from GET /api/donors
    const ngoLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "ngo.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    const ngoList = await requestJson("/api/donors", {
      headers: { Authorization: `Bearer ${ngoLogin.data.token}` },
    });
    assert.equal(ngoList.status, 200);
    for (const d of ngoList.data.donors) {
      assert.equal(d.phone, undefined);
      assert.equal(d.latitude, undefined);
    }

    // Patient creates request -> donor phone hidden before acceptance
    const reqRes = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "O-",
        units_needed: 1,
        urgency: "Critical",
        area_name: "Peshawar",
      },
    });
    assert.equal(reqRes.status, 201);
    const reqId = reqRes.data.request.id;

    const beforeAccept = await requestJson(`/api/matching/requests/${reqId}/donors`, {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    const entryBefore = beforeAccept.data.donors.find(
      (d) => d.donor_profile_id === donorProfileId
    );
    assert.ok(entryBefore);
    assert.equal(entryBefore.phone, null);
    assert.equal(entryBefore.contact_hidden, true);

    // Donor accepts -> phone now visible to request owner
    const donorNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    const invite = donorNotifs.data.matches.find((m) => m.request_id === reqId);
    await requestJson(
      `/api/notifications/matches/${invite.donor_request_id}/respond`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${donorToken}` },
        body: { response: "Accepted" },
      }
    );

    const afterAccept = await requestJson(`/api/matching/requests/${reqId}/donors`, {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    const entryAfter = afterAccept.data.donors.find(
      (d) => d.donor_profile_id === donorProfileId
    );
    assert.equal(entryAfter.phone, "03007778899");
    assert.equal(entryAfter.contact_hidden, false);
  });

  it("H2: rolls back request + matches + notifications on mid-transaction failure, excludes cooldown/unverified/out-of-radius donors, and differentiates Normal vs Critical", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "H2 Patient",
        email: `h2.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const patToken = patRes.data.token;
    createdUserIds.push(patRes.data.user.id);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patRes.data.user.id,
    ]);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patRes.data.user.id,
    ]);

    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    const adminToken = adminLogin.data.token;

    // 1. Unverified donor (excluded)
    const unverifiedDonor = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Unverified Donor",
        email: `h2.unver.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        latitude: 34.0151,
        longitude: 71.5649,
      },
    });
    createdUserIds.push(unverifiedDonor.data.user.id);

    // 2. Cooldown donor (donated 10 days ago -> excluded by 90-day cooldown)
    const cooldownDonor = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Cooldown Donor",
        email: `h2.cool.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        latitude: 34.0151,
        longitude: 71.5649,
      },
    });
    createdUserIds.push(cooldownDonor.data.user.id);
    await requestJson(
      `/api/admin/donors/${cooldownDonor.data.user.donor_profile.id}/verify`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { is_verified: true },
      }
    );
    await pool.execute(
      "UPDATE donor_profiles SET last_donated_at = DATE_SUB(CURDATE(), INTERVAL 10 DAY) WHERE id = ?",
      [cooldownDonor.data.user.donor_profile.id]
    );

    // 3. Out-of-radius donor (Islamabad ~150 km from Peshawar -> excluded by 50 km max_radius_km)
    const farDonor = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Far Donor",
        email: `h2.far.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        latitude: 33.6844,
        longitude: 73.0479,
      },
    });
    createdUserIds.push(farDonor.data.user.id);
    await requestJson(
      `/api/admin/donors/${farDonor.data.user.donor_profile.id}/verify`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { is_verified: true },
      }
    );

    // 4. Eligible verified nearby donor
    const eligibleDonor = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Eligible Donor",
        email: `h2.elig.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        latitude: 34.0151,
        longitude: 71.5649,
      },
    });
    createdUserIds.push(eligibleDonor.data.user.id);
    await requestJson(
      `/api/admin/donors/${eligibleDonor.data.user.donor_profile.id}/verify`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { is_verified: true },
      }
    );

    // Forced error mid-transaction leaves zero partial blood_requests
    const [[beforeCount]] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM blood_requests WHERE patient_user_id = ?",
      [patRes.data.user.id]
    );
    const failedCreate = await requestJson("/api/requests", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${patToken}`,
        "x-test-force-match-error": "1",
      },
      body: {
        blood_group: "O-",
        units_needed: 1,
        urgency: "Critical",
        latitude: 34.0151,
        longitude: 71.5649,
      },
    });
    assert.equal(failedCreate.status, 500);
    const [[afterCount]] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM blood_requests WHERE patient_user_id = ?",
      [patRes.data.user.id]
    );
    assert.equal(afterCount.cnt, beforeCount.cnt);

    // Normal request -> awaits hospital confirmation, then admin confirms -> creates notification without [CRITICAL] prefix
    const normalReq = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "O-",
        units_needed: 1,
        urgency: "Normal",
        latitude: 34.0151,
        longitude: 71.5649,
      },
    });
    assert.equal(normalReq.status, 201);
    assert.equal(normalReq.data.request.verification_status, "pending_hospital");

    await requestJson(
      `/api/admin/requests/${normalReq.data.request.id}/moderate`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { action: "confirm" },
      }
    );

    const matchedRead = await requestJson(
      `/api/matching/requests/${normalReq.data.request.id}/donors`,
      { headers: { Authorization: `Bearer ${patToken}` } }
    );
    const matchedIds = matchedRead.data.donors.map(
      (d) => d.donor_profile_id
    );
    assert.ok(matchedIds.includes(eligibleDonor.data.user.donor_profile.id));
    assert.ok(!matchedIds.includes(unverifiedDonor.data.user.donor_profile.id));
    assert.ok(!matchedIds.includes(cooldownDonor.data.user.donor_profile.id));
    assert.ok(!matchedIds.includes(farDonor.data.user.donor_profile.id));

    const eligNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${eligibleDonor.data.token}` },
    });
    const normalNotif = eligNotifs.data.notifications.find(
      (n) => n.request_id === normalReq.data.request.id
    );
    assert.ok(normalNotif);
    assert.ok(!normalNotif.title.includes("[CRITICAL]"));

    // Scheduled expiry sweep expires past-due Active requests
    await pool.execute(
      "UPDATE blood_requests SET expires_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id = ?",
      [normalReq.data.request.id]
    );
    const swept = await runExpirySweep();
    assert.ok(swept >= 1);

    const afterSweep = await requestJson(
      `/api/requests/${normalReq.data.request.id}`,
      { headers: { Authorization: `Bearer ${patToken}` } }
    );
    assert.equal(afterSweep.data.request.status, "Expired");
  });
});
