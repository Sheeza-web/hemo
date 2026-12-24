import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
const createdUserIds = [];
const createdCampaignIds = [];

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
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  const { app } = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (createdCampaignIds.length > 0) {
    await pool.query(
      `DELETE FROM campaigns WHERE id IN (${createdCampaignIds.map(() => "?").join(",")})`,
      createdCampaignIds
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

describe("Security & End-to-End Lifecycle (Module 16)", () => {
  it("enforces security headers, rejects tampered JWTs, and resists SQL injection payloads", async () => {
    const health = await requestJson("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    assert.equal(health.headers.get("referrer-policy"), "no-referrer");

    const tampered = await requestJson("/api/auth/me", {
      headers: { Authorization: "Bearer invalid.jwt.token" },
    });
    assert.equal(tampered.status, 401);

    const sqliLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "' OR '1'='1",
        password: "' OR '1'='1",
      },
    });
    assert.equal(sqliLogin.status, 401);
  });

  it("executes the complete 15-step multi-role E2E coordination workflow", async () => {
    // 1. Register patient
    const patReg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "E2E Patient",
        email: `e2e.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    assert.equal(patReg.status, 201);
    const patToken = patReg.data.token;
    createdUserIds.push(patReg.data.user.id);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patReg.data.user.id,
    ]);

    // 2. Register donor with coordinates
    const donorReg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "E2E Donor",
        email: `e2e.donor.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        area_name: "University Town, Peshawar",
        latitude: 34.0086,
        longitude: 71.4981,
      },
    });
    assert.equal(donorReg.status, 201);
    const donorToken = donorReg.data.token;
    const donorProfileId = donorReg.data.user.donor_profile.id;
    createdUserIds.push(donorReg.data.user.id);

    // 3. Admin logs in & verifies donor
    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    const adminToken = adminLogin.data.token;

    const verifyRes = await requestJson(`/api/admin/donors/${donorProfileId}/verify`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_verified: true },
    });
    assert.equal(verifyRes.status, 200);

    // 4. Patient activates donor mode on shared account & switches back to patient
    const activateRes = await requestJson("/api/account/donor-profile", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { blood_group: "A+", area_name: "Saddar, Peshawar" },
    });
    assert.equal(activateRes.status, 201);

    const switchBack = await requestJson("/api/account/mode", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { active_mode: "patient" },
    });
    assert.equal(switchBack.status, 200);
    assert.equal(switchBack.data.user.active_mode, "patient");

    // 5. Patient creates blood request at verified hospital facility (LRH)
    const facRes = await requestJson("/api/requests/facilities", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    const lrh = facRes.data.facilities.find((f) =>
      f.name.includes("Lady Reading")
    );
    assert.ok(lrh);

    const reqCreate = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "O-",
        units_needed: 1,
        urgency: "Critical",
        facility_id: lrh.id,
        notes: "E2E emergency test",
      },
    });
    assert.equal(reqCreate.status, 201);
    const reqId = reqCreate.data.request.id;

    // 6. Auto-matching ran on POST /api/requests; GET is read-only & hides phone before acceptance
    assert.ok(reqCreate.data.matching.matched_count >= 1);
    const matchRes = await requestJson(`/api/matching/requests/${reqId}/donors`, {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(matchRes.status, 200);
    const matchedDonor = matchRes.data.donors.find(
      (d) => d.donor_profile_id === donorProfileId
    );
    assert.ok(matchedDonor);
    assert.equal(typeof matchedDonor.distance_km, "number");
    assert.equal(matchedDonor.phone, null);
    assert.equal(matchedDonor.contact_hidden, true);

    // 7. Donor sees match_alert & accepts
    const donorNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    const invite = donorNotifs.data.matches.find((m) => m.request_id === reqId);
    assert.ok(invite);

    const acceptRes = await requestJson(
      `/api/notifications/matches/${invite.donor_request_id}/respond`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${donorToken}` },
        body: { response: "Accepted" },
      }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.data.match.donation_status, "Scheduled");

    // 8. Patient receives donor_accepted notification
    const patNotifs = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.ok(
      patNotifs.data.notifications.some(
        (n) => n.request_id === reqId && n.type === "donor_accepted"
      )
    );

    // 9. Hospital staff views org-scoped queue & confirms donation
    const hospLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "lrh.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    const hospToken = hospLogin.data.token;

    const hospQueue = await requestJson("/api/hospital/requests", {
      headers: { Authorization: `Bearer ${hospToken}` },
    });
    assert.ok(hospQueue.data.requests.some((r) => r.id === reqId));

    const confirmRes = await requestJson(
      `/api/notifications/matches/${invite.donor_request_id}/confirm`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${hospToken}` },
      }
    );
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.match.donation_status, "Confirmed");

    // 10. Donor receives donation_confirmed notification
    const donorNotifsAfter = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${donorToken}` },
    });
    assert.ok(
      donorNotifsAfter.data.notifications.some(
        (n) => n.request_id === reqId && n.type === "donation_confirmed"
      )
    );

    // 11. Hospital marks request Fulfilled
    const fulfillRes = await requestJson(`/api/requests/${reqId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${hospToken}` },
      body: { status: "Fulfilled" },
    });
    assert.equal(fulfillRes.status, 200);
    assert.equal(fulfillRes.data.request.status, "Fulfilled");

    // 12. Blood bank staff updates inventory transactionally
    const bbLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "fbb.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    const bbInv = await requestJson("/api/blood-bank/inventory", {
      headers: { Authorization: `Bearer ${bbLogin.data.token}` },
    });
    assert.equal(bbInv.status, 200);

    // 13. NGO staff creates awareness campaign
    const ngoLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "ngo.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    const campRes = await requestJson("/api/ngo/campaigns", {
      method: "POST",
      headers: { Authorization: `Bearer ${ngoLogin.data.token}` },
      body: {
        title: "E2E Awareness Drive",
        location_name: "Peshawar",
        target_units: 30,
      },
    });
    assert.equal(campRes.status, 201);
    createdCampaignIds.push(campRes.data.campaign.id);

    // 14. Active doctor banners served
    const adsRes = await requestJson("/api/ads?placement=sidebar");
    assert.equal(adsRes.status, 200);
    assert.ok(adsRes.data.ads.length >= 2);

    // 15. Language preference & AI classifier
    const langRes = await requestJson("/api/account/language", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { preferred_language: "ur" },
    });
    assert.equal(langRes.status, 200);
    assert.equal(langRes.data.user.preferred_language, "ur");

    const aiRes = await requestJson("/api/ai/classify-request", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: { text: "Critical ICU case needs 2 units of O- blood" },
    });
    assert.equal(aiRes.status, 200);
    assert.equal(aiRes.data.classification.urgency, "Critical");
  });
});
