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

describe("AI-Assisted Rule-Based Features (Module 14)", () => {
  it("classifies request text deterministically and answers FAQ queries with medical warnings", async () => {
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "AI Tester",
        email: `ai.test.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const token = reg.data.token;
    createdUserIds.push(reg.data.user.id);

    const cls = await requestJson("/api/ai/classify-request", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        text: "Patient in ICU with heavy bleeding after road accident, needs 3 units of O- blood.",
      },
    });
    assert.equal(cls.status, 200);
    assert.equal(cls.data.mode, "rule_based_deterministic");
    assert.equal(cls.data.classification.blood_group, "O-");
    assert.equal(cls.data.classification.urgency, "Critical");
    assert.equal(cls.data.classification.units_needed, 3);
    assert.ok(cls.data.warning.includes("not constitute medical advice"));

    const faq = await requestJson("/api/ai/faq", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: { question: "Who is eligible to donate blood?" },
    });
    assert.equal(faq.status, 200);
    assert.equal(faq.data.matched, true);
    assert.ok(faq.data.answer.includes("18–65"));
    assert.ok(faq.data.warning.includes("hospital blood bank"));
  });
});
