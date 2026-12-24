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

describe("Hospital Dashboard & Coordination (Module 08)", () => {
  it("blocks non-hospital users and enforces org-scoped hospital requests, matches, and reports", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Regular Patient",
        email: `hosp.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const patToken = patRes.data.token;
    createdUserIds.push(patRes.data.user.id);

    // Patient must be denied hospital portal routes
    const denied = await requestJson("/api/hospital/requests", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(denied.status, 403);

    // Create an unrelated request without a hospital facility
    const unrelatedReq = await requestJson("/api/requests", {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
      body: {
        blood_group: "A+",
        units_needed: 1,
        urgency: "Normal",
        area_name: "Private Residence",
      },
    });
    assert.equal(unrelatedReq.status, 201);

    // Log in as seeded hospital staff (Peshawar Medical Network -> LRH + KTH)
    const staffLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "lrh.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    assert.equal(staffLogin.status, 200);
    const staffToken = staffLogin.data.token;

    const hospQueue = await requestJson("/api/hospital/requests", {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(hospQueue.status, 200);
    assert.ok(hospQueue.data.facilities.length >= 2);
    assert.ok(
      hospQueue.data.requests.every((r) => r.organization_id === staffLogin.data.user.organizations[0].id)
    );
    assert.ok(
      !hospQueue.data.requests.some((r) => r.id === unrelatedReq.data.request.id)
    );

    // Hospital staff cannot view matches for an unrelated request outside their org
    const crossOrgMatches = await requestJson(
      `/api/hospital/requests/${unrelatedReq.data.request.id}/matches`,
      { headers: { Authorization: `Bearer ${staffToken}` } }
    );
    assert.equal(crossOrgMatches.status, 403);

    // Hospital staff can view matches for their own org's request
    const ownReqId = hospQueue.data.requests[0].id;
    const ownMatches = await requestJson(
      `/api/hospital/requests/${ownReqId}/matches`,
      { headers: { Authorization: `Bearer ${staffToken}` } }
    );
    assert.equal(ownMatches.status, 200);
    assert.ok(Array.isArray(ownMatches.data.matches));

    // Hospital reports endpoint returns aggregated breakdown
    const reports = await requestJson("/api/hospital/reports", {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(reports.status, 200);
    assert.ok(Array.isArray(reports.data.reports.by_status));
    assert.ok(Array.isArray(reports.data.reports.by_blood_group));
  });
});
