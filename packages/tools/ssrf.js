// SSRF guard for custom MCP URLs. Same rules as api/_connectors.js: https only,
// no localhost / metadata / .local / .internal, no private IPv4/IPv6 after DNS.
"use strict";

const dns = require("dns").promises;
const net = require("net");

const deps = {
  lookup: (host) => dns.lookup(host, { all: true })
};

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
  }
  const s = String(ip).toLowerCase();
  if (s.startsWith("::ffff:")) return privateIp(s.slice(7));
  return s === "::1" || s === "::" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
}

function allowLocalMock() {
  return process.env.TED_ALLOW_LOCAL_MCP === "1" && process.env.NODE_ENV !== "production" && !process.env.VERCEL;
}

async function safeUrl(raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch (e) {
    const err = new Error("invalid_url");
    err.code = "ssrf";
    throw err;
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (allowLocalMock() && (u.protocol === "http:" || u.protocol === "https:") && (host === "127.0.0.1" || host === "localhost")) {
    return u.href;
  }
  if (u.protocol !== "https:") {
    const err = new Error("https_required");
    err.code = "ssrf";
    throw err;
  }
  if (u.username || u.password) {
    const err = new Error("url_credentials_forbidden");
    err.code = "ssrf";
    throw err;
  }
  if (!host || /^(localhost|metadata\.google\.internal)$/i.test(host) || /\.(local|internal|localhost)$/i.test(host)) {
    const err = new Error("private_host");
    err.code = "ssrf";
    throw err;
  }
  if (net.isIP(host)) {
    if (privateIp(host)) {
      const err = new Error("private_host");
      err.code = "ssrf";
      throw err;
    }
    return u.href;
  }
  let all = [];
  try { all = await deps.lookup(host); } catch (e) {
    const err = new Error("dns_failed");
    err.code = "ssrf";
    throw err;
  }
  if (!all.length || all.some((a) => privateIp(a.address))) {
    const err = new Error("private_host");
    err.code = "ssrf";
    throw err;
  }
  return u.href;
}

module.exports = { deps, privateIp, safeUrl, allowLocalMock };
