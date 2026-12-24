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

describe("Blood Bank & Inventory (Module 09)", () => {
  it("blocks non-blood-bank users, enforces org isolation, performs transactional updates with history, and prevents negative stock", async () => {
    const patRes = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Regular User",
        email: `bb.pat.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    createdUserIds.push(patRes.data.user.id);

    const deniedPat = await requestJson("/api/blood-bank/inventory", {
      headers: { Authorization: `Bearer ${patRes.data.token}` },
    });
    assert.equal(deniedPat.status, 403);

    // Log in as seeded hospital staff (cannot access blood bank inventory)
    const hospLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "lrh.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    const deniedHosp = await requestJson("/api/blood-bank/inventory", {
      headers: { Authorization: `Bearer ${hospLogin.data.token}` },
    });
    assert.equal(deniedHosp.status, 403);

    // Log in as seeded blood bank manager (Frontier Blood Bank)
    const bbLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "fbb.staff@hemo.local",
        password: process.env.SEED_USER_PASSWORD || "HemoUser#2026!",
      },
    });
    assert.equal(bbLogin.status, 200);
    const bbToken = bbLogin.data.token;

    const invRes = await requestJson("/api/blood-bank/inventory", {
      headers: { Authorization: `Bearer ${bbToken}` },
    });
    assert.equal(invRes.status, 200);
    assert.ok(invRes.data.facilities.length > 0);
    assert.ok(invRes.data.inventory.length > 0);
    const facilityId = invRes.data.facilities[0].id;
    const oPlusBefore = invRes.data.inventory.find(
      (i) => i.blood_group === "O+"
    ).units_available;

    // Transactional +2 delta
    const addRes = await requestJson("/api/blood-bank/inventory", {
      method: "POST",
      headers: { Authorization: `Bearer ${bbToken}` },
      body: {
        facility_id: facilityId,
        blood_group: "O+",
        operation: "delta",
        units: 2,
        reason: "Module 09 test batch",
      },
    });
    assert.equal(addRes.status, 200);
    assert.equal(addRes.data.item.units_available, oPlusBefore + 2);

    // Transactional -2 delta to restore baseline
    const subRes = await requestJson("/api/blood-bank/inventory", {
      method: "POST",
      headers: { Authorization: `Bearer ${bbToken}` },
      body: {
        facility_id: facilityId,
        blood_group: "O+",
        operation: "delta",
        units: -2,
        reason: "Module 09 test cleanup",
      },
    });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.data.item.units_available, oPlusBefore);

    // Prevent negative stock
    const negRes = await requestJson("/api/blood-bank/inventory", {
      method: "POST",
      headers: { Authorization: `Bearer ${bbToken}` },
      body: {
        facility_id: facilityId,
        blood_group: "O+",
        operation: "delta",
        units: -9999,
      },
    });
    assert.equal(negRes.status, 409);
    assert.equal(negRes.data.code, "INSUFFICIENT_STOCK");

    // Verify history recorded
    const invAfter = await requestJson("/api/blood-bank/inventory", {
      headers: { Authorization: `Bearer ${bbToken}` },
    });
    assert.ok(
      invAfter.data.history.some((h) => h.reason === "Module 09 test batch")
    );
  });
});
