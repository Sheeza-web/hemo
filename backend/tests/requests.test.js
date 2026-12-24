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

describe("Blood Requests (Module 04)", () => {
  it("lists verified facilities, creates a request with unique code, enforces owner-only status updates, and auto-expires past-due requests", async () => {
    const ownerRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Request Owner",
        email: `req.owner.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    assert.equal(ownerRes.status, 201);
    const ownerToken = ownerRes.data.token;
    createdUserIds.push(ownerRes.data.user.id);

    const otherRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Other User",
        email: `req.other.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    assert.equal(otherRes.status, 201);
    const otherToken = otherRes.data.token;
    createdUserIds.push(otherRes.data.user.id);

    // 1. List verified facilities
    const facRes = await requestJson("/api/requests/facilities", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(facRes.status, 200);
    assert.ok(facRes.data.facilities.length > 0);
    const facilityId = facRes.data.facilities[0].id;

    // 2. Create blood request
    const createRes = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: {
        blood_group: "O-",
        units_needed: 2,
        urgency: "Critical",
        facility_id: facilityId,
        notes: "ICU Ward 2",
      },
    });
    assert.equal(createRes.status, 201);
    const created = createRes.data.request;
    assert.match(created.request_code, /^HEMO-\d{4}-[0-9A-F]{6}$/);
    assert.equal(created.status, "Active");
    assert.equal(created.patient_user_id, ownerRes.data.user.id);

    // 3. Another user cannot update status
    const forbiddenStatus = await requestJson(`/api/requests/${created.id}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${otherToken}` },
      body: { status: "Cancelled" },
    });
    assert.equal(forbiddenStatus.status, 403);

    // 4. Owner can cancel their request
    const cancelRes = await requestJson(`/api/requests/${created.id}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: { status: "Cancelled" },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.request.status, "Cancelled");

    // 5. Auto-expire past-due Active requests on read
    const expCreate = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: {
        blood_group: "A+",
        units_needed: 1,
        urgency: "Normal",
        area_name: "Saddar, Peshawar",
      },
    });
    const expId = expCreate.data.request.id;
    await pool.execute(
      "UPDATE blood_requests SET expires_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id = ?",
      [expId]
    );

    const getExp = await requestJson(`/api/requests/${expId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(getExp.status, 200);
    assert.equal(getExp.data.request.status, "Expired");
  });
});
