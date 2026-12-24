import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";

let server;
let baseUrl;
let adminToken;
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
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  const { app } = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const loginRes = await requestJson("/api/auth/login", {
    method: "POST",
    body: {
      email: "admin@hemo.local",
      password: "HemoAdmin#2026!",
    },
  });
  assert.equal(loginRes.status, 200);
  adminToken = loginRes.data.token;
});

after(async () => {
  if (createdAdIds.length > 0) {
    await pool.query(
      `DELETE FROM ads WHERE id IN (${createdAdIds.map(() => "?").join(",")})`,
      createdAdIds
    );
  }
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

describe("H5 Advertisement Integrity & Reporting", () => {
  it("requires session_id, deduplicates repeat events per session/day, and produces accurate report & CSV", async () => {
    const createRes = await requestJson("/api/ads/admin", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        advertiser_name: "H5 Integrity Clinic",
        title: "H5 Integrity Clinic — Verified Banner",
        specialty: "Internal Medicine",
        placement: "sidebar",
      },
    });
    assert.equal(createRes.status, 201);
    const adId = createRes.data.ad.id;
    createdAdIds.push(adId);

    // 1. Missing session_id must return 400
    const missingSess = await requestJson(`/api/ads/${adId}/impression`, {
      method: "POST",
      body: {},
    });
    assert.equal(missingSess.status, 400);
    assert.equal(missingSess.data.code, "SESSION_ID_REQUIRED");

    // 2. First impression + click for session A count
    const sessA = `h5_sess_a_${Date.now()}`;
    const impA1 = await requestJson(`/api/ads/${adId}/impression`, {
      method: "POST",
      body: { session_id: sessA },
    });
    assert.equal(impA1.status, 200);
    assert.equal(impA1.data.counted, true);
    assert.equal(impA1.data.duplicate, false);

    // 3. Duplicate impression for session A inside window is ignored
    const impA2 = await requestJson(`/api/ads/${adId}/impression`, {
      method: "POST",
      body: { session_id: sessA },
    });
    assert.equal(impA2.status, 200);
    assert.equal(impA2.data.counted, false);
    assert.equal(impA2.data.duplicate, true);

    const clkA1 = await requestJson(`/api/ads/${adId}/click`, {
      method: "POST",
      body: { session_id: sessA },
    });
    assert.equal(clkA1.status, 200);
    assert.equal(clkA1.data.counted, true);

    const clkA2 = await requestJson(`/api/ads/${adId}/click`, {
      method: "POST",
      body: { session_id: sessA },
    });
    assert.equal(clkA2.status, 200);
    assert.equal(clkA2.data.counted, false);
    assert.equal(clkA2.data.duplicate, true);

    // 4. Second unique session (impression only) gives 2 impressions, 1 click => 50% CTR
    const sessB = `h5_sess_b_${Date.now()}`;
    const impB = await requestJson(`/api/ads/${adId}/impression`, {
      method: "POST",
      body: { session_id: sessB },
    });
    assert.equal(impB.status, 200);
    assert.equal(impB.data.counted, true);

    // 5. Admin JSON report matches raw events
    const reportRes = await requestJson("/api/ads/admin/report", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reportRes.status, 200);
    const camp = reportRes.data.campaigns.find((c) => c.ad_id === adId);
    assert.ok(camp, "Campaign should appear in report");
    assert.equal(camp.impressions, 2);
    assert.equal(camp.clicks, 1);
    assert.equal(camp.ctr_percent, 50);

    // 6. Admin CSV export
    const csvRes = await requestJson("/api/ads/admin/report?format=csv", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
    assert.ok(
      typeof csvRes.data === "string" &&
        csvRes.data.includes("event_date,ad_id,advertiser_name,title,impressions,clicks,ctr_percent")
    );
    assert.ok(csvRes.data.includes("H5 Integrity Clinic"));
  });
});
