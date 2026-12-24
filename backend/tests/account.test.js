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

describe("Shared Patient/Donor Account & Forgot Password (Module 03)", () => {
  it("blocks switching to donor mode before activating donor profile, then persists activation and mode switches", async () => {
    const email = `shared.${Date.now()}@hemo.test`;
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Shared User",
        email,
        phone: "03005551234",
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    assert.equal(reg.status, 201);
    const token = reg.data.token;
    createdUserIds.push(reg.data.user.id);

    // Cannot switch to donor mode without donor_profile
    const blockedSwitch = await requestJson("/api/account/mode", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: { active_mode: "donor" },
    });
    assert.equal(blockedSwitch.status, 400);
    assert.equal(blockedSwitch.data.code, "DONOR_PROFILE_REQUIRED");

    // Activate donor profile on the same account
    const activated = await requestJson("/api/account/donor-profile", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        blood_group: "AB+",
        area_name: "Hayatabad, Peshawar",
      },
    });
    assert.equal(activated.status, 201);
    assert.equal(activated.data.user.has_donor_profile, true);
    assert.equal(activated.data.user.active_mode, "donor");
    assert.equal(activated.data.user.donor_profile.blood_group, "AB+");

    // Toggle donor availability
    const availOff = await requestJson("/api/account/donor-availability", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: { is_available: false },
    });
    assert.equal(availOff.status, 200);
    assert.equal(availOff.data.user.donor_profile.is_available, 0);

    // Switch back to patient mode and verify persistence via /api/auth/me
    const toPatient = await requestJson("/api/account/mode", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: { active_mode: "patient" },
    });
    assert.equal(toPatient.status, 200);
    assert.equal(toPatient.data.user.active_mode, "patient");

    const me = await requestJson("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.active_mode, "patient");
    assert.equal(me.data.user.has_donor_profile, true);
  });

  it("accepts forgot-password requests without leaking account existence", async () => {
    const res = await requestJson("/api/auth/forgot-password", {
      method: "POST",
      body: { identifier: "nonexistent@hemo.test" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
  });
});
