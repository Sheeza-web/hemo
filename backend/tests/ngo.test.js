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

describe("NGO Limited Awareness & Campaigns (Module 11)", () => {
  it("allows verified NGO staff to manage awareness campaigns while denying clinical hospital/inventory portals and non-NGO users", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Non NGO User",
        email: `ngo.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    createdUserIds.push(patRes.data.user.id);

    const denied = await requestJson("/api/ngo/campaigns", {
      headers: { Authorization: `Bearer ${patRes.data.token}` },
    });
    assert.equal(denied.status, 403);

    // Log in as seeded NGO coordinator
    const ngoLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "ngo.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    assert.equal(ngoLogin.status, 200);
    const ngoToken = ngoLogin.data.token;

    // NGO cannot access hospital clinical queue or blood bank inventory
    const hospDenied = await requestJson("/api/hospital/requests", {
      headers: { Authorization: `Bearer ${ngoToken}` },
    });
    assert.equal(hospDenied.status, 403);

    const bbDenied = await requestJson("/api/blood-bank/inventory", {
      headers: { Authorization: `Bearer ${ngoToken}` },
    });
    assert.equal(bbDenied.status, 403);

    // Launch an awareness campaign
    const createRes = await requestJson("/api/ngo/campaigns", {
      method: "POST",
      headers: { Authorization: `Bearer ${ngoToken}` },
      body: {
        title: "Peshawar Youth Blood Awareness Drive",
        location_name: "Peshawar University",
        target_units: 100,
      },
    });
    assert.equal(createRes.status, 201);
    const campId = createRes.data.campaign.id;
    createdCampaignIds.push(campId);

    // Update campaign progress & complete
    const updRes = await requestJson(`/api/ngo/campaigns/${campId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${ngoToken}` },
      body: { units_collected: 25, status: "Completed" },
    });
    assert.equal(updRes.status, 200);

    const listRes = await requestJson("/api/ngo/campaigns", {
      headers: { Authorization: `Bearer ${ngoToken}` },
    });
    assert.equal(listRes.status, 200);
    const found = listRes.data.campaigns.find((c) => c.id === campId);
    assert.equal(found.units_collected, 25);
    assert.equal(found.status, "Completed");
  });
});
