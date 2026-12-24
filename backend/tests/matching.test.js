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

describe("Compatibility & Matching Engine (Module 06)", () => {
  it("matches compatible donors, excludes incompatible groups, handles location_unavailable, persists without duplicates, and includes disclaimer", async () => {
    // Patient needing B+
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Match Patient",
        email: `match.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    assert.equal(patRes.status, 201);
    const patToken = patRes.data.token;
    createdUserIds.push(patRes.data.user.id);
    await pool.execute("UPDATE users SET is_verified = 1 WHERE id = ?", [
      patRes.data.user.id,
    ]);

    // Donor without coordinates (O-, compatible with B+)
    const donorNoCoords = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "NoCoords O- Donor",
        email: `match.nocoord.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O-",
        area_name: "Peshawar",
      },
    });
    assert.equal(donorNoCoords.status, 201);
    createdUserIds.push(donorNoCoords.data.user.id);

    // Incompatible donor (A+, should NOT match B+)
    const donorIncompat = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Incompat A+ Donor",
        email: `match.incompat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "A+",
        latitude: 34.0151,
        longitude: 71.5649,
      },
    });
    assert.equal(donorIncompat.status, 201);
    createdUserIds.push(donorIncompat.data.user.id);

    // Admin verifies donorNoCoords so they pass default verification eligibility
    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    await requestJson(
      `/api/admin/donors/${donorNoCoords.data.user.donor_profile.id}/verify`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminLogin.data.token}` },
        body: { is_verified: true },
      }
    );

    // Create B+ request at LRH (auto-matching runs inside POST /api/requests)
    const facRes = await requestJson("/api/requests/facilities", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    const reqCreate = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "B+",
        units_needed: 1,
        urgency: "Critical",
        facility_id: facRes.data.facilities[0].id,
      },
    });
    assert.equal(reqCreate.status, 201);
    const reqId = reqCreate.data.request.id;

    // Read-only GET + idempotent POST re-run
    const match1 = await requestJson(`/api/matching/requests/${reqId}/donors`, {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(match1.status, 200);
    assert.ok(match1.data.disclaimer.includes("coordination platform only"));
    assert.deepEqual(match1.data.compatible_groups, ["B+", "B-", "O+", "O-"]);

    const matchedProfileIds = match1.data.donors.map((d) => d.donor_profile_id);
    assert.ok(matchedProfileIds.includes(donorNoCoords.data.user.donor_profile.id));
    assert.ok(!matchedProfileIds.includes(donorIncompat.data.user.donor_profile.id));

    const noCoordEntry = match1.data.donors.find(
      (d) => d.donor_profile_id === donorNoCoords.data.user.donor_profile.id
    );
    assert.equal(noCoordEntry.distance_km, null);
    assert.equal(noCoordEntry.location_status, "location_unavailable");
    assert.equal(noCoordEntry.phone, null);

    const rerun = await requestJson(`/api/matching/requests/${reqId}/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(rerun.status, 200);

    const [pairRows] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM donor_requests WHERE request_id = ?",
      [reqId]
    );
    assert.equal(pairRows[0].cnt, rerun.data.donors.length);

    // Non-owner cannot run matching for this request
    const forbidden = await requestJson(`/api/matching/requests/${reqId}/donors`, {
      headers: { Authorization: `Bearer ${donorIncompat.data.token}` },
    });
    assert.equal(forbidden.status, 403);
  });
});
