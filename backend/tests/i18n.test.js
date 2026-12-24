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

describe("Multilingual Preference Persistence (Module 15)", () => {
  it("persists preferred_language (en, ur, ps) on user profile and rejects unsupported codes", async () => {
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Lang User",
        email: `lang.user.${Date.now()}@hemo.test`,
        password: "StrongPassword#123",
        role: "patient",
      },
    });
    const token = reg.data.token;
    createdUserIds.push(reg.data.user.id);
    assert.equal(reg.data.user.preferred_language, "en");

    const invalid = await requestJson("/api/account/language", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: { preferred_language: "fr" },
    });
    assert.equal(invalid.status, 400);

    for (const code of ["ur", "ps", "en"]) {
      const upd = await requestJson("/api/account/language", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
        body: { preferred_language: code },
      });
      assert.equal(upd.status, 200);
      assert.equal(upd.data.user.preferred_language, code);

      const me = await requestJson("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(me.data.user.preferred_language, code);
    }
  });
});
