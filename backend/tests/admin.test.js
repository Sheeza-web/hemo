import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
const createdUserIds = [];
const createdOrgIds = [];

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
  if (createdOrgIds.length > 0) {
    await pool.query(
      `DELETE FROM organizations WHERE id IN (${createdOrgIds.map(() => "?").join(",")})`,
      createdOrgIds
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

describe("Admin Dashboard & Org Verification (Module 10)", () => {
  it("denies non-admin access, provisions multi-facility orgs, verifies donors, suspends/reactivates users, and records audit logs", async () => {
    const donorReg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Admin Test Donor",
        email: `adm.donor.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "donor",
        blood_group: "A+",
      },
    });
    createdUserIds.push(donorReg.data.user.id);
    const donorProfileId = donorReg.data.user.donor_profile.id;

    // Non-admin denied
    const denied = await requestJson("/api/admin/overview", {
      headers: { Authorization: `Bearer ${donorReg.data.token}` },
    });
    assert.equal(denied.status, 403);

    // Log in as seeded admin
    const adminLogin = await requestJson("/api/auth/login", {
      method: "POST",
      body: {
        identifier: "admin@hemo.local",
        password: process.env.SEED_ADMIN_PASSWORD || "HemoAdmin#2026!",
      },
    });
    const adminToken = adminLogin.data.token;

    // Create organization + initial facility + initial staff user
    const staffEmail = `hmc.staff.${Date.now()}@hemo.test`;
    const orgCreate = await requestJson("/api/admin/organizations", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "Hayatabad Medical Network",
        type: "hospital",
        registration_number: "KP-HOSP-TEST-99",
        status: "pending",
        facility_name: "HMC Main Block",
        facility_area: "Hayatabad, Peshawar",
        staff_email: staffEmail,
        staff_password: "StaffPassword#123",
      },
    });
    assert.equal(orgCreate.status, 201);
    const orgId = orgCreate.data.organization.id;
    createdOrgIds.push(orgId);
    if (orgCreate.data.organization.staff_user_id) {
      createdUserIds.push(orgCreate.data.organization.staff_user_id);
    }

    // Add a second facility to the same organization
    const fac2 = await requestJson(`/api/admin/organizations/${orgId}/facilities`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: "HMC Trauma Center", area_name: "Phase 4, Hayatabad" },
    });
    assert.equal(fac2.status, 201);

    // Verify the organization
    const verifyOrg = await requestJson(`/api/admin/organizations/${orgId}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { status: "verified" },
    });
    assert.equal(verifyOrg.status, 200);

    // Verify donor profile
    const verifyDonor = await requestJson(`/api/admin/donors/${donorProfileId}/verify`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_verified: true },
    });
    assert.equal(verifyDonor.status, 200);

    // Suspend & reactivate donor user
    const suspendUser = await requestJson(`/api/admin/users/${donorReg.data.user.id}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { action: "suspend" },
    });
    assert.equal(suspendUser.status, 200);

    const suspendedMe = await requestJson("/api/auth/me", {
      headers: { Authorization: `Bearer ${donorReg.data.token}` },
    });
    assert.equal(suspendedMe.status, 403);

    const activateUser = await requestJson(`/api/admin/users/${donorReg.data.user.id}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { action: "activate" },
    });
    assert.equal(activateUser.status, 200);

    // Overview includes audit logs
    const overview = await requestJson("/api/admin/overview", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(overview.status, 200);
    assert.ok(overview.data.audit_logs.length > 0);
  });
});
