"use strict";
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const media = require("./_media.js");

const originalFetch = global.fetch;
after(() => { global.fetch = originalFetch; media._resetAllowCache(); });

function res() {
  const h = {};
  return {
    statusCode: 0,
    headers: h,
    body: null,
    setHeader(k, v) { h[k] = v; },
    end(v) { this.body = v; }
  };
}

test("safePath allows public listing folders and rejects traversal", () => {
  assert.equal(media.safePath("properties/P-1/a.jpg"), "properties/P-1/a.jpg");
  assert.equal(media.safePath("../etc/passwd"), null);
  assert.equal(media.safePath("mail/secret.pdf"), "mail/secret.pdf");
  assert.equal(media.safePath("clients/x.jpg"), "clients/x.jpg");
  assert.equal(media.parseWidth("480"), 480);
  assert.equal(media.parseWidth("999"), 0);
});

test("unknown or private paths never hit storage", async () => {
  media._resetAllowCache();
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes("/rpc/nd_public_listings")) return { ok: true, json: async () => [{ pics: ["properties/P-1/cover.jpg"], cover: "properties/P-1/cover.jpg" }] };
    if (String(url).includes("/rpc/")) return { ok: true, json: async () => [] };
    throw new Error("storage should not be called: " + url);
  };
  const r = res();
  await media({ method: "GET", url: "/api/media?p=" + encodeURIComponent("mail/a.pdf") }, r);
  assert.equal(r.statusCode, 404);
  const r2 = res();
  await media({ method: "GET", url: "/api/media?p=" + encodeURIComponent("properties/OTHER/x.jpg") + "&w=480" }, r2);
  assert.equal(r2.statusCode, 404);
  assert.ok(calls.every((u) => u.includes("/rpc/")));
});

test("published listing image is served with long CDN cache headers", async () => {
  media._resetAllowCache();
  const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/rpc/nd_public_listings")) return { ok: true, json: async () => [{ pics: ["properties/P-1/cover.jpg"] }] };
    if (u.includes("/rpc/")) return { ok: true, json: async () => [] };
    if (u.includes("/storage/v1/object/sign/") && !u.includes("token=")) return { ok: true, json: async () => ({ signedURL: "/object/sign/nd-files/properties/P-1/cover.jpg?token=t" }) };
    if (u.includes("/storage/v1/object")) return { ok: true, status: 200, headers: { get: () => "image/jpeg" }, arrayBuffer: async () => jpeg };
    throw new Error("unexpected " + u);
  };
  const r = res();
  await media({ method: "GET", url: "/api/media?p=" + encodeURIComponent("properties/P-1/cover.jpg") + "&w=480" }, r);
  assert.equal(r.statusCode, 200);
  assert.match(String(r.headers["Cache-Control"]), /s-maxage=31536000/);
  assert.ok(r.body && r.body.length > 0);
});
