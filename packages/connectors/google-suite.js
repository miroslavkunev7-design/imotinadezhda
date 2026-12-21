// The CRM uses one encrypted credential for a Google sign-in. Individual
// read-only connections remain supported and do not inherit write access.
"use strict";
const prefix = "https://www.googleapis.com/auth/";
const services = ["drive", "gmail", "calendar", "contacts"];
const requested = ["drive", "gmail.readonly", "gmail.compose", "calendar.events",
  "calendar.freebusy", "contacts.readonly"].map(s => prefix + s);
function capabilities(scopes, provider, readOnly = false) {
  const has = (...names) => names.some(name => scopes.includes(prefix + name));
  const ops = [];
  if (provider === "drive" && has("drive", "drive.readonly")) {
    ops.push("search", "read");
    if (!readOnly && has("drive")) ops.push("upload", "rename");
  }
  if (provider === "gmail" && has("gmail.readonly", "gmail.modify")) {
    ops.push("search", "read");
    if (!readOnly && has("gmail.compose", "gmail.modify")) ops.push("create_draft", "send");
  }
  if (provider === "calendar" && has("calendar", "calendar.readonly", "calendar.events", "calendar.events.readonly")) {
    ops.push("list");
    if (has("calendar", "calendar.readonly", "calendar.freebusy", "calendar.events.freebusy")) ops.push("freebusy");
    if (!readOnly && has("calendar", "calendar.events")) ops.push("create", "update");
  }
  if (provider === "contacts" && has("contacts.readonly", "contacts")) ops.push("list");
  return ops;
}
function granted(scopes) {
  return services.filter(p => capabilities(scopes, p).length > 0);
}
function serviceScopes(scopes, provider) {
  return scopes.filter(s => s === prefix + provider || s.startsWith(prefix + provider + "."));
}
module.exports = { services, requested, capabilities, granted, serviceScopes };
