// Stage 10: daily briefing — queued quiet-hours alerts, calendar/tasks, watcher hits.
"use strict";

function listOf(v) {
  return Array.isArray(v) ? v : [];
}

function build(input) {
  const deferred = listOf(input && (input.deferred || input.queued));
  const calendar = listOf(input && (input.calendar || input.events));
  const tasks = listOf(input && input.tasks);
  const hits = listOf(input && (input.hits || input.watchers));
  const lines = [];
  lines.push("Сутрешен преглед");
  if (deferred.length) {
    lines.push("Отложени известия (" + deferred.length + "):");
    deferred.slice(0, 20).forEach((d) => lines.push("- " + (d.title || d.body || d.summary || "известие")));
  } else {
    lines.push("Няма отложени известия от тихите часове.");
  }
  if (calendar.length) {
    lines.push("Календар:");
    calendar.slice(0, 20).forEach((e) => lines.push("- " + (e.title || e.summary || "събитие") + (e.at || e.start ? " · " + (e.at || e.start) : "")));
  }
  if (tasks.length) {
    lines.push("Задачи:");
    tasks.slice(0, 20).forEach((t) => lines.push("- " + (t.title || t.name || "задача")));
  }
  if (hits.length) {
    lines.push("Наблюдения:");
    hits.slice(0, 20).forEach((h) => lines.push("- " + (h.title || h.summary || h.kind || "watcher")));
  }
  return {
    ok: true,
    kind: "briefing",
    deferred: deferred.length,
    calendar: calendar.length,
    tasks: tasks.length,
    hits: hits.length,
    text: lines.join("\n"),
    title: "Дневен брифинг"
  };
}

module.exports = { build };
