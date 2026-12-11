const assert = require("node:assert/strict");
const test = require("node:test");
const { tools } = require("./tools.js");

function mockStore({ rejectNotes = false, changeBeforeUpdate = false } = {}) {
  const rows = {
    nd_clients: [{ id: "c1", data: { name: "Test" }, updated_at: "revision-1" }],
    nd_properties: [{ id: "p1", data: { title: "Test", price: 100 }, updated_at: "revision-1" }],
    nd_events: [],
    nd_activities: []
  };
  return {
    rows,
    sb: {
      from(table) {
        let mode = "read";
        let write;
        const filters = [];
        const q = {
          select() { return q; },
          order() { return q; },
          eq(key, value) { filters.push([key, value]); return q; },
          is(key, value) { return q.eq(key, value); },
          update(payload) { mode = "update"; write = payload; return q; },
          upsert(payload) { mode = "upsert"; write = payload; return q; },
          limit() { return Promise.resolve({ data: rows[table] }); },
          async maybeSingle() {
            if (mode === "update" && changeBeforeUpdate) rows[table][0].updated_at = "revision-2";
            const row = rows[table].find(r => filters.every(([key, val]) => r[key] === val));
            if (row && mode === "update") Object.assign(row, write);
            return { data: row ? structuredClone(row) : null };
          },
          async single() {
            assert.equal(mode, "upsert");
            if (table === "nd_activities" && rejectNotes) return { error: { message: "Activity write failed" } };
            const id = write.id || "new-" + rows[table].length;
            const row = { ...write, id, updated_at: "revision-1" };
            rows[table].push(row);
            return { data: row };
          }
        };
        return q;
      }
    }
  };
}

function run(store, name, args) {
  const tool = tools[name];
  return tool.run(store, tool.input.parse(args));
}

test("owner phone and price survive property creation and editing", async () => {
  const store = mockStore();
  const values = { ownerPhone: "test-phone", ownerPrice: 95 };
  const draft = await run(store, "properties.create", { title: "Test", ...values });
  const result = await run(store, "properties.update", { id: "p1", ...values });
  for (const row of [draft, result, store.rows.nd_properties[0].data]) {
    assert.equal(row.ownerPhone, values.ownerPhone);
    assert.equal(row.ownerPrice, values.ownerPrice);
  }
  assert.equal(result.price, 100);
});

test("unknown CRM edit keys are rejected, id alone cannot report an update", async () => {
  for (const tool of ["properties.update", "clients.update", "calendar.update"]) {
    assert.equal(tools[tool].input.safeParse({ id: "p1", unknownField: 3 }).success, false);
    await assert.rejects(run(mockStore(), tool, { id: "p1" }), /поле/);
  }
  assert.equal(tools["properties.update"].input.safeParse({ id: "p1", status: "Активен" }).success, false);
});

test("concurrent property change returns a conflict and preserves the existing record", async () => {
  const store = mockStore({ changeBeforeUpdate: true });
  await assert.rejects(run(store, "properties.update", { id: "p1", price: 200 }), { status: 409 });
  assert.equal(store.rows.nd_properties[0].data.price, 100);
});

test("a failed note write propagates and leaves last contact unchanged", async () => {
  const store = mockStore({ rejectNotes: true });
  await assert.rejects(run(store, "clients.add_note", { client_id: "c1", body: "Test note" }), /Activity write failed/);
  assert.equal(store.rows.nd_activities.length, 0);
  assert.equal(store.rows.nd_clients[0].data.contact_at, undefined);
});

test("note receipt identifies the saved activity and distinguishes partial success", async () => {
  for (const conflict of [false, true]) {
    const store = mockStore({ changeBeforeUpdate: conflict });
    const result = await run(store, "clients.add_note", { client_id: "c1", body: "Test note" });
    assert.equal(store.rows.nd_activities.length, 1);
    assert.equal(result.activity_id, store.rows.nd_activities[0].id);
    assert.equal(result.contact_updated, !conflict);
    assert.equal(Boolean(result.warning), conflict);
  }
});

test("an afternoon viewing gets a later end time and can be found through the calendar", async () => {
  const store = mockStore();
  const event = await run(store, "calendar.create", { title: "Test", type: "viewing", date: "2026-12-10", from: "16:30", client_id: "c1" });
  assert.equal(event.to, "17:30");
  const list = await run(store, "calendar.list", { from: "2026-12-10", to: "2026-12-10", type: "viewing" });
  assert.equal(list[0].id, event.id);
  assert.equal(list[0].client_id, "c1");
  await assert.rejects(run(store, "calendar.update", { id: event.id, to: "15:00" }), /Крайният час/);
  assert.equal(store.rows.nd_events[0].data.to, "17:30");
  const updated = await run(store, "calendar.update", { id: event.id, from: "18:00", to: "19:00" });
  assert.equal(updated.to, "19:00");
});

test("viewing date, clock and same-day end are validated before creating the booking", async () => {
  const store = mockStore();
  const base = { type: "viewing", title: "Test", date: "2026-12-10" };
  for (const invalid of [{ date: "2026-02-31" }, { from: "27:60" }]) {
    assert.equal(tools["calendar.create"].input.safeParse({ ...base, ...invalid }).success, false);
  }
  await assert.rejects(run(store, "calendar.create", { ...base, from: "16:00", to: "15:00" }), /Крайният час/);
  await assert.rejects(run(store, "calendar.create", { ...base, from: "23:20" }), /Посочете краен час/);
  assert.equal(store.rows.nd_events.length, 0);
});
