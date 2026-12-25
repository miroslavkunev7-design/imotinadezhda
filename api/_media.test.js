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

function fakeSite(state) {
  return async (url) => {
    const u = String(url);
    if (u.includes("/rpc/nd_public_listings2")) { state.reads++; return state.down ? { ok: false, status: 500 } : { ok: true, json: async () => state.pics.length ? [{ pics: state.pics.slice() }] : [] }; }
    if (u.includes("/rpc/")) return state.down ? { ok: false, status: 500 } : { ok: true, json: async () => [] };
    if (u.includes("/storage/v1/object/sign/") && !u.includes("token=")) return { ok: true, json: async () => ({ signedURL: "/object/sign/nd-files/x?token=t" }) };
    if (u.includes("/storage/v1/object")) return state.gone ? { ok: false, status: 500 } : { ok: true, status: 200, headers: { get: () => "image/jpeg" }, arrayBuffer: async () => Buffer.from("photo") };
    throw new Error("unexpected " + u);
  };
}
async function ask(path) {
  const r = res();
  await media({ method: "GET", url: "/api/media?p=" + encodeURIComponent(path) }, r);
  return r;
}
const show = async (path) => (await ask(path)).statusCode;

test("a photo added to a listing shows within seconds, not after the five minute list expires", async (t) => {
  media._resetAllowCache();
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const state = { reads: 0, pics: ["properties/P-1/a.jpg"] };
  global.fetch = fakeSite(state);
  assert.equal(await show("properties/P-1/a.jpg"), 200);
  state.pics.push("properties/P-1/new.jpg");
  now += 6000;
  assert.equal(await show("properties/P-1/new.jpg"), 200);
  assert.equal(state.reads, 2);
});

test("guessing private paths does not read the listings again on every request", async (t) => {
  media._resetAllowCache();
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const state = { reads: 0, pics: ["properties/P-1/a.jpg"] };
  global.fetch = fakeSite(state);
  for (let i = 0; i < 20; i++) assert.equal(await show("mail/" + i + ".pdf"), 404);
  assert.equal(state.reads, 1);
  now += 6000;
  await Promise.all([1, 2, 3, 4].map((i) => show("clients/" + i + ".jpg")));
  assert.equal(state.reads, 2);
});

test("a database hiccup does not hide the photos that were already public", async (t) => {
  media._resetAllowCache();
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const state = { reads: 0, pics: ["properties/P-1/a.jpg"] };
  global.fetch = fakeSite(state);
  assert.equal(await show("properties/P-1/a.jpg"), 200);
  state.down = true;
  now += 6 * 60 * 1000;
  assert.equal(await show("properties/P-1/a.jpg"), 200);
  now += 60 * 60 * 1000;
  assert.equal(await show("properties/P-1/a.jpg"), 502);
  state.down = false;
  state.pics = ["properties/P-1/b.jpg"];
  now += 6000;
  assert.equal(await show("properties/P-1/a.jpg"), 404);
  assert.equal(await show("properties/P-1/b.jpg"), 200);
});

test("a photo added right after the list was read is shown on its first request", async () => {
  media._resetAllowCache();
  const state = { reads: 0, pics: ["properties/P-1/photos/a.jpg"] };
  global.fetch = fakeSite(state);
  assert.equal(await show("properties/P-1/photos/a.jpg"), 200);
  state.pics.push("properties/P-1/photos/1.jpg", "properties/P-1/photos/2.jpg", "properties/P-1/photos/3.jpg");
  const started = Date.now();
  assert.deepEqual(await Promise.all([1, 2, 3].map((n) => show("properties/P-1/photos/" + n + ".jpg"))), [200, 200, 200]);
  assert.ok(Date.now() - started < 1500);
  assert.equal(state.reads, 2);
});

test("a database that is down at the first request is a temporary error, never a remembered missing photo", async () => {
  media._resetAllowCache();
  const state = { reads: 0, pics: ["properties/P-1/photos/a.jpg"], down: true };
  global.fetch = fakeSite(state);
  const r = await ask("properties/P-1/photos/a.jpg");
  assert.equal(r.statusCode, 502);
  assert.equal(r.headers["Cache-Control"], "no-store");
  state.down = false;
  assert.equal(await show("properties/P-1/photos/a.jpg"), 200);
});

test("the last listing taken down is no longer served", async (t) => {
  media._resetAllowCache();
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const state = { reads: 0, pics: ["properties/P-1/a.jpg"] };
  global.fetch = fakeSite(state);
  assert.equal(await show("properties/P-1/a.jpg"), 200);
  state.pics = [];
  now += 6 * 60 * 1000;
  assert.equal(await show("properties/P-1/a.jpg"), 404);
});

test("a file the storage cannot read is asked for again within seconds", async () => {
  media._resetAllowCache();
  const state = { reads: 0, pics: ["properties/P-1/photos/a.jpg"], gone: true };
  global.fetch = fakeSite(state);
  const r = await ask("properties/P-1/photos/a.jpg");
  assert.equal(r.statusCode, 404);
  assert.equal(r.headers["Cache-Control"], "public, max-age=5");
});

test("dots inside a photo name are fine, parent folders are not", () => {
  assert.equal(media.safePath("properties/P-1/photos/1-001-kuhnya..jpg"), "properties/P-1/photos/1-001-kuhnya..jpg");
  for (const p of ["properties/../mail/a.pdf", "properties/P-1/..", "a/./b", "%2e%2e/mail", "properties/%2e%2e/mail/a.pdf"]) assert.equal(media.safePath(p), null);
});
