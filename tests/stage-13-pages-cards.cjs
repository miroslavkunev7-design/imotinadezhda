"use strict";
// Stage 13: collaborative pages, live canvases, rich cards, Hobby 12.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const PAGES = require(path.join(root, "packages/pages/index.js"));
const CARDS = require(path.join(root, "packages/cards/index.js"));
const SAFETY = require(path.join(root, "packages/safety/index.js"));
const ROUTINES = require(path.join(root, "packages/routines/index.js"));
const PAGESHTTP = require(path.join(root, "api/_pages-http.js"));
const CARDSHTTP = require(path.join(root, "api/_cards-http.js"));
const { createServer } = require(path.join(root, "apps/worker/server.js"));

let failed = 0;
function check(name, fn) {
  try { fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.error("not ok  " + name + "\n    " + (e && e.stack || e)); }
}
async function checkAsync(name, fn) {
  try { await fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.error("not ok  " + name + "\n    " + (e && e.stack || e)); }
}

const TENANT = "7e0d4a11-0d01-4e0d-8ade-000000000001";
const TENANT_B = "8f1e5b22-1e12-4f1e-9bde-000000000002";
const USER = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const USER_C = "33333333-3333-4333-8333-333333333333";

function ctx(extra) {
  return Object.assign({ tenantId: TENANT, userId: USER }, extra || {});
}
function ctxMate() {
  return { tenantId: TENANT, userId: USER_C };
}
function ctxB() {
  return { tenantId: TENANT_B, userId: USER_B };
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

process.env.TED_PAGES_TEST = "1";
process.env.TED_CARDS_TEST = "1";
process.env.TED_SAFETY_TEST = "1";
process.env.TED_ROUTINE_TEST = "1";
process.env.TED_MEMORY_STORE = "memory";

check("Hobby functions stay at 12, no new api/*.js, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  ["pages.js", "cards.js", "canvas.js"].forEach((f) => assert.ok(!fns.includes(f), f));
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  assert.strictEqual(Object.keys(vercel.functions).length, 9);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_pages-http/);
  assert.match(tools, /_cards-http/);
  ["_pages-http.js", "_cards-http.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "api", f)), f);
  });
  ["index.js", "crdt.js", "store.js", "comments.js", "slots.js", "sandbox.js", "realtime.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/pages", f)), f);
  });
  ["index.js", "schema.js", "providers.js", "orders.js", "store.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/cards", f)), f);
  });
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0013_ted_dot_stage13_pages_cards.sql"), "utf8");
  ["page_versions", "page_comments", "page_shares", "page_updates", "page_slots", "chat_cards", "card_orders"].forEach((t) => {
    assert.match(sql, new RegExp(t));
  });
  assert.match(sql, /force row level security/i);
  assert.match(sql, /revoke all on public\.pages from authenticated, anon/i);
  assert.doesNotMatch(sql, /grant insert/i);
  assert.doesNotMatch(sql, /grant update/i);
  assert.doesNotMatch(sql, /grant delete/i);
  assert.doesNotMatch(sql, /drop table/i);
  const cloud = fs.readFileSync(path.join(root, "apps/ted-desktop/electron/backend/cloud.js"), "utf8");
  ["page_create", "page_slot_set", "card_search", "card_purchase"].forEach((a) => assert.match(cloud, new RegExp(a)));
  const editor = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/PageEditor.jsx"), "utf8");
  assert.match(editor, /Canvas/);
  assert.match(editor, /@ted/);
  const view = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/CanvasView.jsx"), "utf8");
  assert.match(view, /sandbox=\{SANDBOX\}/);
  assert.match(view, /allow-scripts/);
  assert.doesNotMatch(view, /allow-same-origin/);
  const cardsUi = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/RichCards.jsx"), "utf8");
  ["shopping", "flights", "hotels", "cars", "restaurants", "places", "events", "tickets", "cart", "form"].forEach((k) => {
    assert.match(cardsUi, new RegExp(k));
  });
  const canvas = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/Canvas.jsx"), "utf8");
  assert.match(canvas, /docx/);
  assert.match(canvas, /pdf/);
  const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /stage-13-pages-cards/);
  const providers = fs.readFileSync(path.join(root, "packages/cards/providers.js"), "utf8");
  ["GOOGLE_PLACES_API_KEY", "DUFFEL_API_KEY", "LITEAPI_KEY", "SERPAPI_KEY", "TICKETMASTER_KEY"].forEach((k) => {
    assert.match(providers, new RegExp(k));
  });
  assert.doesNotMatch(providers, /sk_live|AIza[0-9A-Za-z_-]{10,}/);
});

check("sandbox iframe isolation: allow-scripts without allow-same-origin", () => {
  const spec = PAGES.SANDBOX.iframeAttrs();
  assert.strictEqual(spec.sandbox, "allow-scripts");
  assert.ok(PAGES.SANDBOX.isSafeSandbox(spec.sandbox));
  assert.strictEqual(PAGES.SANDBOX.isSafeSandbox("allow-scripts allow-same-origin"), false);
  const wrapped = PAGES.SANDBOX.inspectHtml("<h1>chart</h1><script>window.x=1</script>");
  assert.strictEqual(wrapped.isolated, true);
  assert.match(wrapped.srcDoc, /Content-Security-Policy/);
  assert.match(wrapped.csp, /default-src 'none'/);
  assert.doesNotMatch(wrapped.sandbox, /allow-same-origin/);
});

(async () => {
  await checkAsync("Eval 6: two users edit, @ted edits only the selected block, CRDT merges", async () => {
    PAGES.resetPages();
    const created = await PAGES.createPage(ctx(), {
      title: "Оферта",
      blocks: [{ id: "intro", text: "Въведение" }, { id: "price", text: "Цена 100" }]
    });
    assert.ok(created.ok, JSON.stringify(created));
    const pageId = created.page.id;
    const shared = await PAGES.sharePage(ctx(), { page_id: pageId, grantee_user_id: USER_C, role: "edit" });
    assert.ok(shared.ok, JSON.stringify(shared));
    const a = await PAGES.applyUpdate(ctx(), { page_id: pageId, block_id: "intro", text: "Въведение от А" });
    assert.ok(a.ok, JSON.stringify(a));
    const b = await PAGES.applyUpdate(ctxMate(), { page_id: pageId, block_id: "price", text: "Цена 120" });
    assert.ok(b.ok, JSON.stringify(b));
    const merged = await PAGES.getPage(ctx(), pageId);
    const texts = Object.fromEntries((merged.page.blocks || []).map((bl) => [bl.id, bl.text]));
    assert.strictEqual(texts.intro, "Въведение от А");
    assert.strictEqual(texts.price, "Цена 120");
    const comment = await PAGES.addComment(ctxMate(), {
      page_id: pageId,
      block_id: "price",
      body: "@ted сложи 130"
    });
    assert.ok(comment.ok, JSON.stringify(comment));
    assert.ok(comment.ted && comment.ted.ok, JSON.stringify(comment.ted));
    assert.strictEqual(comment.ted.edited_block, "price");
    assert.strictEqual(comment.ted.others_unchanged, true);
    const after = await PAGES.getPage(ctx(), pageId);
    const afterTexts = Object.fromEntries((after.page.blocks || []).map((bl) => [bl.id, bl.text]));
    assert.strictEqual(afterTexts.intro, "Въведение от А");
    assert.match(afterTexts.price, /130|ted|сложи/i);
    const denied = await PAGES.getPage(ctxB(), pageId);
    assert.strictEqual(denied.ok, false);
    const versions = await PAGES.listVersions(ctx(), pageId);
    assert.ok((versions.versions || []).length >= 2);
  });

  await checkAsync("Canvas is updated by a routine data slot without rewriting HTML", async () => {
    PAGES.resetPages();
    ROUTINES.resetEngine();
    const canvas = await PAGES.createCanvas(ctx(), { title: "Табло", html: "<p>keep-html</p>", data_slots: { price: "100" } });
    assert.ok(canvas.ok, JSON.stringify(canvas));
    const routine = ROUTINES.createRoutine(ctx(), {
      title: "Обнови цена",
      prompt: "slot",
      canvas_id: canvas.canvas.id,
      data_slot: "price"
    });
    assert.ok(routine.ok, JSON.stringify(routine));
    const stored = ROUTINES.STORE.routines.get(ROUTINES.STORE.keyOf(ctx(), routine.routine.id));
    stored.canvas_id = canvas.canvas.id;
    stored.data_slot = "price";
    ROUTINES.setLlm(async () => ({ ok: true, text: "145", tokens: 8 }));
    const ran = await ROUTINES.executeRoutine(ctx(), stored, new Date(), null);
    assert.ok(ran.ok, JSON.stringify(ran));
    const live = await PAGES.getCanvas(ctx(), canvas.canvas.id);
    assert.strictEqual(live.canvas.html, "<p>keep-html</p>");
    assert.strictEqual(String(live.canvas.data_slots.price), "145");
    const other = await PAGES.getCanvas(ctxB(), canvas.canvas.id);
    assert.strictEqual(other.ok, false);
  });

  await checkAsync("Eval 22: interactive flight card SOF→LON, select, no purchase without approval", async () => {
    CARDS.resetCards();
    SAFETY.resetSafety();
    process.env.DUFFEL_API_KEY = "duffel-test-key";
    CARDS.setFetch(async (url) => {
      if (String(url).indexOf("duffel.com") !== -1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              offers: [
                { id: "off_1", total_amount: "189.00", total_currency: "EUR", owner: { name: "BG Air" } },
                { id: "off_2", total_amount: "210.00", total_currency: "EUR", owner: { name: "LON Air" } }
              ]
            }
          })
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });
    const found = await CARDS.search(ctx(), { kind: "flights", origin: "SOF", destination: "LON", from: "SOF", to: "LON" });
    assert.ok(found.ok, JSON.stringify(found));
    assert.ok((found.card.payload.options || found.card.view.options || []).length >= 1);
    const options = found.card.payload.options || found.card.view.options;
    assert.ok(options[0].price != null);
    assert.match(found.fenced, /untrusted_content/);
    const picked = await CARDS.selectOffer(ctx(), { card_id: found.card.id, offer_id: options[0].id });
    assert.ok(picked.ok, JSON.stringify(picked));
    assert.strictEqual(picked.purchased, false);
    const blocked = await CARDS.purchase(ctx(), { card_id: found.card.id, offer_id: options[0].id, amount: options[0].price, kind: "flights" });
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.error, "approval_required");
    const spoof = await CARDS.purchase(ctx(), { card_id: found.card.id, offer_id: options[0].id, amount: options[0].price, approved: true });
    assert.strictEqual(spoof.ok, false);
    assert.strictEqual(spoof.error, "approval_required");
    const pendingId = blocked.approval && blocked.approval.id;
    assert.ok(pendingId);
    const decided = await SAFETY.decideApproval(ctx(), pendingId, "allow");
    assert.ok(decided.ok, JSON.stringify(decided));
    const bought = await CARDS.purchase(ctx(), {
      card_id: found.card.id,
      offer_id: options[0].id,
      amount: options[0].price,
      kind: "flights",
      approvalId: pendingId
    });
    assert.ok(bought.ok, JSON.stringify(bought));
    const reuse = await CARDS.purchase(ctx(), {
      card_id: found.card.id,
      offer_id: options[0].id,
      amount: options[0].price,
      kind: "flights",
      approvalId: pendingId
    });
    assert.strictEqual(reuse.ok, false);
    const spoofTool = await CARDS.purchase(ctx(), { tool: "web_search", offer_id: "x", amount: 50 });
    assert.strictEqual(spoofTool.ok, false);
    assert.strictEqual(spoofTool.error, "approval_required");
    const badAmount = await CARDS.purchase(ctx(), { offer_id: "x", amount: "nope" });
    assert.strictEqual(badAmount.ok, false);
    assert.strictEqual(badAmount.error, "invalid_amount");
  });

  await checkAsync("Eval 23: shopping card with prices from at least 3 shops", async () => {
    CARDS.resetCards();
    process.env.SERPAPI_KEY = "serp-test-key";
    CARDS.setFetch(async (url) => {
      if (String(url).indexOf("serpapi.com") !== -1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            shopping_results: [
              { product_id: "p1", title: "Кафемашина", extracted_price: 199, source: "Магазин А", link: "https://a.example/p" },
              { product_id: "p2", title: "Кафемашина", extracted_price: 189, source: "Магазин Б", link: "https://b.example/p" },
              { product_id: "p3", title: "Кафемашина", extracted_price: 205, source: "Магазин В", link: "https://c.example/p" }
            ]
          })
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });
    const found = await CARDS.search(ctx(), { kind: "shopping", query: "кафемашина" });
    assert.ok(found.ok, JSON.stringify(found));
    const options = found.card.payload.options || [];
    const shops = new Set(options.map((o) => o.merchant).filter(Boolean));
    assert.ok(shops.size >= 3, JSON.stringify(options));
    options.forEach((o) => assert.ok(o.price != null));
    const listed = await CARDS.listCards(ctxB());
    assert.strictEqual((listed.cards || []).length, 0);
  });

  await checkAsync("missing provider keys return 501 and never invent production rows", async () => {
    CARDS.resetCards();
    ["GOOGLE_PLACES_API_KEY", "DUFFEL_API_KEY", "LITEAPI_KEY", "SERPAPI_KEY", "TICKETMASTER_KEY"].forEach((k) => delete process.env[k]);
    const flights = await CARDS.search(ctx(), { kind: "flights", origin: "SOF", destination: "LON" });
    assert.strictEqual(flights.ok, false);
    assert.strictEqual(flights.status, 501);
    assert.strictEqual(flights.error, "not_implemented");
    const shop = await CARDS.search(ctx(), { kind: "shopping", query: "x" });
    assert.strictEqual(shop.status, 501);
    const hotels = await CARDS.search(ctx(), { kind: "hotels", city: "London" });
    assert.strictEqual(hotels.status, 501);
    const places = await CARDS.search(ctx(), { kind: "places", query: "Sofia" });
    assert.strictEqual(places.status, 501);
    const events = await CARDS.search(ctx(), { kind: "events", query: "concert" });
    assert.strictEqual(events.status, 501);
  });

  await checkAsync("compare, chart, form, cart cards persist per tenant user", async () => {
    CARDS.resetCards();
    const cmp = await CARDS.compare(ctx(), { columns: ["name", "price"], rows: [{ name: "A", price: 1 }, { name: "B", price: 2 }] });
    assert.ok(cmp.ok);
    const ch = await CARDS.chart(ctx(), { series: [{ label: "яну", value: 3 }] });
    assert.ok(ch.ok);
    const form = await CARDS.formCard(ctx(), { question: "Брой гости?", fields: [{ name: "guests", label: "Гости" }] });
    assert.ok(form.ok);
    const submitted = await CARDS.submitForm(ctx(), { card_id: form.card.id, answers: { guests: "2" } });
    assert.ok(submitted.ok);
    const cart = await CARDS.cartAdd(ctx(), { items: [{ id: "sku1", title: "Кафе", price: 12, merchant: "А" }] });
    assert.ok(cart.ok);
    const mine = await CARDS.listCards(ctx());
    assert.ok((mine.cards || []).length >= 4);
  });

  await checkAsync("HTTP pages/cards stay on worker routes and reject other tenants", async () => {
    PAGES.resetPages();
    CARDS.resetCards();
    const worker = createServer();
    const port = await listen(worker);
    const created = await fetch("http://127.0.0.1:" + port + "/api/pages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER },
      body: JSON.stringify({ action: "page_create", title: "HTTP", markdown: "Здравей" })
    });
    const createdJson = await created.json();
    assert.ok(created.ok, JSON.stringify(createdJson));
    const stolen = await fetch("http://127.0.0.1:" + port + "/api/pages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT_B, "x-user-id": USER_B },
      body: JSON.stringify({ action: "page_get", id: createdJson.page.id })
    });
    assert.ok(stolen.status === 404 || stolen.status === 403);
    const card = await fetch("http://127.0.0.1:" + port + "/api/cards", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER },
      body: JSON.stringify({ action: "card_chart", series: [{ label: "a", value: 1 }] })
    });
    const cardJson = await card.json();
    assert.ok(card.ok, JSON.stringify(cardJson));
    worker.close();
    assert.ok(typeof PAGESHTTP.handle === "function");
    assert.ok(typeof CARDSHTTP.handle === "function");
  });

  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status === 0) {
    await checkAsync("migration 0013 applies twice, hides secrets, isolates tenant+user", async () => {
      const db = "ted_stage13_pages";
      spawnSync("sudo", ["-u", "postgres", "psql", "-c", "DROP DATABASE IF EXISTS " + db], { encoding: "utf8" });
      const created = spawnSync("sudo", ["-u", "postgres", "psql", "-c", "CREATE DATABASE " + db], { encoding: "utf8" });
      assert.strictEqual(created.status, 0, created.stderr);
      const file = (p) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: fs.readFileSync(p, "utf8") });
      const run = (sql) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
      let r = run(`
        create schema if not exists auth;
        create table if not exists auth.users (id uuid primary key, email text);
        create or replace function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create or replace function auth.jwt() returns jsonb language sql stable as $$
          select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
        $$;
        create table if not exists public.nd_staff (user_id uuid primary key, role text);
      `);
      assert.strictEqual(r.status, 0, r.stderr);
      ["0001_ted_dot_multitenant.sql", "0013_ted_dot_stage13_pages_cards.sql", "0013_ted_dot_stage13_pages_cards.sql"].forEach((f) => {
        const out = file(path.join(root, "supabase/migrations", f));
        assert.strictEqual(out.status, 0, f + " " + out.stderr);
      });
      r = run(`
        insert into auth.users(id, email) values
          ('${USER}', 'a@example.test'),
          ('${USER_B}', 'b@example.test'),
          ('${USER_C}', 'c@example.test')
          on conflict do nothing;
        insert into tenants (id, name) values
          ('${TENANT}', 'Stage13 A'),
          ('${TENANT_B}', 'Stage13 B')
          on conflict do nothing;
        insert into tenant_members (tenant_id, user_id, role) values
          ('${TENANT}', '${USER}', 'owner'),
          ('${TENANT}', '${USER_C}', 'member'),
          ('${TENANT_B}', '${USER_B}', 'owner')
          on conflict do nothing;
        insert into pages (id, tenant_id, user_id, owner_id, title, markdown, yjs_state) values
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '${TENANT}', '${USER}', '${USER}', 'A', 'visible', decode('c2VjcmV0','base64')),
          ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '${TENANT_B}', '${USER_B}', '${USER_B}', 'B', 'other', decode('b3RoZXI=','base64'));
        insert into canvas_pages (id, tenant_id, user_id, title, html, data_slots, yjs_state) values
          ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', '${TENANT}', '${USER}', 'live', '<p>x</p>', '{"price":"1"}', decode('eWpz','base64'));
        insert into chat_cards (id, tenant_id, user_id, kind, payload, fenced) values
          ('dddddddd-dddd-4ddd-8ddd-ddddddddddd4', '${TENANT}', '${USER}', 'shopping', '{"options":[]}', 'hidden-fence');
        insert into card_orders (id, tenant_id, user_id, kind, status, approval_id) values
          ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5', '${TENANT}', '${USER}', 'order', 'pending', 'ffffffff-ffff-4fff-8fff-fffffffffff6');
        grant authenticated to postgres;
        set role authenticated;
        select set_config('request.jwt.claim.sub', '${USER}', true);
        select set_config('request.jwt.claims', '{"sub":"${USER}","app_metadata":{"tenant_id":"${TENANT}"}}', true);
        do $$
        declare n int; leaked boolean := false;
        begin
          select count(*) into n from pages;
          if n <> 1 then raise exception 'page isolation failed: %', n; end if;
          begin
            perform yjs_state from pages;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected pages.yjs_state'; end if;
          begin
            perform yjs_state from canvas_pages;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected canvas_pages.yjs_state'; end if;
          begin
            perform fenced from chat_cards;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected chat_cards.fenced'; end if;
          begin
            insert into pages (tenant_id, title) values ('${TENANT}', 'nope');
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated inserted pages'; end if;
        end $$;
        reset role;
        set role anon;
        do $$
        declare leaked boolean := false;
        begin
          begin
            perform id from pages;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'anon selected pages'; end if;
          begin
            perform id from chat_cards;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'anon selected chat_cards'; end if;
        end $$;
        reset role;
      `);
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);

      process.env.TED_PAGES_PG_DB = db;
      PAGES.resetPages();
      const hydrated = await PAGES.listPages(ctx());
      assert.ok((hydrated.pages || []).some((p) => p.title === "A"), JSON.stringify(hydrated));
      PAGES.resetPages();
      CARDS.resetCards();
      const cards = await CARDS.listCards(ctx());
      assert.ok((cards.cards || []).some((c) => c.kind === "shopping"), JSON.stringify(cards));
      delete process.env.TED_PAGES_PG_DB;
    });
  } else {
    console.log("skip  local Postgres is not available for Stage 13 SQL");
  }

  if (failed) {
    console.error("\n" + failed + " failed");
    process.exit(1);
  }
  console.log("\nall Stage 13 checks passed");
})();
