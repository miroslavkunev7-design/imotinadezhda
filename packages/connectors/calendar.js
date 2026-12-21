// Google Calendar: list + free/busy. Create/update only after Stage 06 approval.
"use strict";

const RT = require("./runtime.js");

function calId(args) {
  return encodeURIComponent(String((args && (args.calendarId || args.calendar_id)) || "primary"));
}

async function list(ctx, args) {
  const timeMin = args.timeMin || args.from || new Date().toISOString();
  const timeMax = args.timeMax || args.to || new Date(Date.now() + 7 * 86400000).toISOString();
  const url = "https://www.googleapis.com/calendar/v3/calendars/" + calId(args) +
    "/events?singleEvents=true&orderBy=startTime&timeMin=" + encodeURIComponent(timeMin) +
    "&timeMax=" + encodeURIComponent(timeMax);
  const got = await RT.authed(ctx, "calendar", url);
  if (!got.ok) return got;
  const events = ((got.json && got.json.items) || []).map((e) => ({
    id: e.id,
    summary: e.summary || "",
    start: e.start || {},
    end: e.end || {},
    location: e.location || "",
    description: e.description || ""
  }));
  return { ok: true, events, fenced: RT.SAFETY.fence("calendar:list", JSON.stringify(events)) };
}

async function freebusy(ctx, args) {
  const body = {
    timeMin: args.timeMin || args.from || new Date().toISOString(),
    timeMax: args.timeMax || args.to || new Date(Date.now() + 86400000).toISOString(),
    items: [{ id: args.calendarId || "primary" }]
  };
  const got = await RT.authed(ctx, "calendar", "https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!got.ok) return got;
  return { ok: true, calendars: (got.json && got.json.calendars) || {}, fenced: RT.SAFETY.fence("calendar:freebusy", JSON.stringify(got.json || {})) };
}

function eventBody(args) {
  return {
    summary: args.summary || args.title || "",
    description: args.description || args.body || "",
    location: args.location || "",
    start: args.start && typeof args.start === "object" ? args.start : { dateTime: args.start || args.startTime },
    end: args.end && typeof args.end === "object" ? args.end : { dateTime: args.end || args.endTime }
  };
}

async function create(ctx, args) {
  const payload = Object.assign({ calendarId: String((args && (args.calendarId || args.calendar_id)) || "primary") }, eventBody(args || {}));
  const gate = await RT.requireWrite(ctx, "calendar", "create", payload, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("calendar", gate.approval || {}, payload);
    return gate;
  }
  const event = eventBody(args || {});
  const got = await RT.authed(ctx, "calendar", "https://www.googleapis.com/calendar/v3/calendars/" + calId(args) + "/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event)
  });
  if (!got.ok) return got;
  return { ok: true, event: { id: got.json && got.json.id, summary: payload.summary } };
}

async function update(ctx, args) {
  const id = String(args.id || args.eventId || "");
  if (!id) return { ok: false, error: "id_required" };
  const payload = Object.assign({ id, calendarId: String((args && (args.calendarId || args.calendar_id)) || "primary") }, eventBody(args || {}));
  const gate = await RT.requireWrite(ctx, "calendar", "update", payload, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("calendar", gate.approval || {}, payload);
    return gate;
  }
  const got = await RT.authed(ctx, "calendar", "https://www.googleapis.com/calendar/v3/calendars/" + calId(args) + "/events/" + encodeURIComponent(id), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventBody(args || {}))
  });
  if (!got.ok) return got;
  return { ok: true, event: { id, summary: payload.summary } };
}

async function exec(ctx, op, args) {
  if (op === "list" || op === "events") return list(ctx, args || {});
  if (op === "freebusy" || op === "free_busy") return freebusy(ctx, args || {});
  if (op === "create") return create(ctx, args || {});
  if (op === "update") return update(ctx, args || {});
  return { ok: false, error: "unknown_op" };
}

module.exports = { exec, list, freebusy, create, update };
