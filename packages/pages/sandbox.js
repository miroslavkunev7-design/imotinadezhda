// Isolated iframe sandbox for agent-generated HTML/Chart/Map artifacts.
"use strict";

const SANDBOX = "allow-scripts";
const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: https:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "worker-src 'none'"
].join("; ");

function iframeAttrs() {
  return {
    sandbox: SANDBOX,
    referrerPolicy: "no-referrer",
    csp: CSP,
    credentialless: true
  };
}

function isSafeSandbox(value) {
  const s = String(value || "");
  if (!/\ballow-scripts\b/.test(s)) return false;
  if (/\ballow-same-origin\b/.test(s)) return false;
  if (/\ballow-top-navigation\b/.test(s)) return false;
  if (/\ballow-popups\b/.test(s)) return false;
  if (/\ballow-forms\b/.test(s)) return false;
  return s.trim() === SANDBOX;
}

function wrapSrcDoc(html) {
  const body = String(html || "");
  return "<!doctype html><html><head><meta charset=\"utf-8\">" +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"" + CSP.replace(/"/g, "") + "\">" +
    "</head><body>" + body + "</body></html>";
}

function inspectHtml(html) {
  const attrs = iframeAttrs();
  return {
    sandbox: attrs.sandbox,
    csp: attrs.csp,
    srcDoc: wrapSrcDoc(html),
    isolated: isSafeSandbox(attrs.sandbox) && !/allow-same-origin/.test(attrs.sandbox)
  };
}

module.exports = { SANDBOX, CSP, iframeAttrs, isSafeSandbox, wrapSrcDoc, inspectHtml };
