import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
const createdUserIds = [];
const createdAdIds = [];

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
  if (createdAdIds.length > 0) {
    await pool.query(
      `DELETE FROM ads WHERE id IN (${createdAdIds.map(() => "?").join(",")})`,
      createdAdIds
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

describe("Advertisements & Doctor Banners (Module 12)", () => {
  it("serves seeded doctor banners, tracks impressions/clicks, and enforces admin-only ad CRUD", async () => {
    const activeRes = await requestJson("/api/ads?placement=sidebar");
    assert.equal(activeRes.status, 200);
    assert.ok(activeRes.data.ads.some((a) => a.advertiser_name.includes("Neha Siddique")));
    assert.ok(activeRes.data.ads.some((a) => a.advertiser_name.includes("Mahnoor Farhan")));

    // Non-admin cannot access admin ad CRUD
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Regular Viewer",
        email: `ads.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    createdUserIds.push(patRes.data.user.id);

    const denied = await requestJson("/api/ads/admin", {
      headers: { Authorization: `Bearer ${patRes.data.token}` },
    });
    assert.equal(denied.status, 403);

    // Admin creates, tracks, pauses, and deletes an ad
    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    const adminToken = adminLogin.data.token;

    const createRes = await requestJson("/api/ads/admin", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        advertiser_name: "Dr. Test Specialist",
        title: "Dr. Test Specialist — Blood Care",
        specialty: "Hematology",
        placement: "sidebar",
      },
    });
    assert.equal(createRes.status, 201);
    const adId = createRes.data.ad.id;
    createdAdIds.push(adId);

    const testSessionId = `ads_test_${Date.now()}`;
    const impRes = await requestJson(`/api/ads/${adId}/impression`, {
      method: "POST",
      body: { session_id: testSessionId },
    });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.data.counted, true);
    const clkRes = await requestJson(`/api/ads/${adId}/click`, {
      method: "POST",
      body: { session_id: testSessionId },
    });
    assert.equal(clkRes.status, 200);
    assert.equal(clkRes.data.counted, true);

    const listAdmin = await requestJson("/api/ads/admin", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const tracked = listAdmin.data.ads.find((a) => a.id === adId);
    assert.equal(tracked.impressions_count, 1);
    assert.equal(tracked.clicks_count, 1);

    const pauseRes = await requestJson(`/api/ads/admin/${adId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: false },
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.data.ad.is_active, 0);

    const delRes = await requestJson(`/api/ads/admin/${adId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delRes.status, 200);
  });
});
