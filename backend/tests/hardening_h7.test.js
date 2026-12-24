import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../server.js";
import { pool } from "../config/db.js";
import { attachSocketServer } from "../socket/socketAuth.js";
import { createNotification } from "../utils/notify.js";
import { io as createClient } from "../../frontend/node_modules/socket.io-client/build/esm/index.js";

let server;
let ioServer;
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
  ioServer = attachSocketServer(server, ["http://localhost:5173"]);
  app.set("io", ioServer);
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
  await new Promise((resolve) => ioServer.close(resolve));
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

describe("H7 Notification Delivery States & Socket.IO Reconnection", () => {
  it("persists offline notifications as 'created', emits live as 'emitted', marks 'read', and avoids duplicates on reconnect", async () => {
    const email = `h7_donor_${Date.now()}@hemo.test`;
    const reg = await requestJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "H7 Socket Donor",
        email,
        phone: `0303${Math.floor(1000000 + Math.random() * 8999999)}`,
        password: "StrongPassword#1",
        role: "donor",
        blood_group: "O+",
      },
    });
    assert.equal(reg.status, 201);
    const userId = reg.data.user.id;
    const token = reg.data.token;
    createdUserIds.push(userId);

    // 1. Offline notification -> delivery_status === 'created'
    const offlineNotif = await createNotification({
      userId,
      type: "match_alert",
      title: "Offline Blood Request Alert",
      message: "You have a compatible request while offline.",
      io: ioServer,
    });
    assert.equal(offlineNotif.delivery_status, "created");

    const listOffline = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listOffline.status, 200);
    assert.equal(listOffline.data.notifications.length, 1);
    assert.equal(listOffline.data.notifications[0].delivery_status, "created");

    // 2. Connect socket -> live notification emitted -> delivery_status === 'emitted'
    const socket = createClient(baseUrl, {
      auth: { token },
      transports: ["websocket"],
    });

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Socket connect timeout")), 4000);
      socket.on("connect", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.on("connect_error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    // Give Socket.IO a tick to join user room
    await new Promise((r) => setTimeout(r, 100));

    const livePromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Did not receive live notification")), 4000);
      socket.once("notification:new", (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });

    const onlineNotif = await createNotification({
      userId,
      type: "match_alert",
      title: "Live Blood Request Alert",
      message: "You have a compatible request while online.",
      io: ioServer,
    });
    const received = await livePromise;
    assert.equal(received.id, onlineNotif.id);
    assert.equal(onlineNotif.delivery_status, "emitted");
    assert.ok(onlineNotif.emitted_at, "emitted_at should be set");

    // 3. Mark live notification read -> delivery_status === 'read'
    const readRes = await requestJson(`/api/notifications/${onlineNotif.id}/read`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(readRes.status, 200);

    // 4. Disconnect and reconnect -> no duplicates
    socket.disconnect();
    const socket2 = createClient(baseUrl, {
      auth: { token },
      transports: ["websocket"],
    });
    await new Promise((resolve) => socket2.on("connect", resolve));
    socket2.disconnect();

    const listFinal = await requestJson("/api/notifications", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listFinal.status, 200);
    assert.equal(listFinal.data.notifications.length, 2);

    const byId = new Map(listFinal.data.notifications.map((n) => [n.id, n]));
    assert.equal(byId.get(offlineNotif.id).delivery_status, "created");
    assert.equal(byId.get(onlineNotif.id).delivery_status, "read");
  });
});
