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

describe("Donor Dashboard & Availability (Module 05)", () => {
  it("lists donors without inventing fake distances when origin coords are absent, and computes Haversine when coords are provided", async () => {
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Donor Tester",
        email: `donor.m05.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "O+",
        area_name: "Saddar, Peshawar",
      },
    });
    assert.equal(reg.status, 201);
    const token = reg.data.token;
    createdUserIds.push(reg.data.user.id);

    // Without origin coordinates -> distance_band must be 'Location unavailable' and no PII exposed
    const noOrigin = await requestJson("/api/donors", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(noOrigin.status, 200);
    assert.equal(noOrigin.data.origin_available, false);
    assert.ok(noOrigin.data.donors.every((d) => d.distance_band === "Location unavailable"));
    assert.ok(noOrigin.data.donors.every((d) => d.phone === undefined && d.latitude === undefined));

    // Update donor location with real coordinates
    const locUpdate = await requestJson("/api/donors/me/location", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        area_name: "University Town, Peshawar",
        latitude: 34.0086,
        longitude: 71.4981,
      },
    });
    assert.equal(locUpdate.status, 200);
    assert.equal(locUpdate.data.user.donor_profile.area_name, "University Town, Peshawar");

    // With origin coordinates -> rounded distance_band calculated, still no PII
    const withOrigin = await requestJson(
      "/api/donors?lat=34.0151&lon=71.5649&radius=20",
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    assert.equal(withOrigin.status, 200);
    assert.equal(withOrigin.data.origin_available, true);
    assert.ok(withOrigin.data.donors.length > 0);
    assert.ok(withOrigin.data.donors.every((d) => typeof d.distance_band === "string" && d.distance_band !== "Location unavailable"));
    assert.ok(withOrigin.data.donors.every((d) => d.phone === undefined && d.latitude === undefined));

    // Donation history endpoint returns array
    const hist = await requestJson("/api/donors/me/history", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(hist.status, 200);
    assert.ok(Array.isArray(hist.data.history));
  });
});
