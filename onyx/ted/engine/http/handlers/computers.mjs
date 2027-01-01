// The computers Kapka works on: the cloud one, and the owner's own through a small program.
import { CAPABILITIES, INPUT_ACTION_SCHEMA, fromBase64, toBase64 } from '../../computers/base.mjs';
import { KapkaError } from '../../errors.mjs';
import { CONFIRM, EMPTY, bool, closed, line, mine, oneOf, readQuery, text, whole } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape } from '../shapes.mjs';

const MB = 1024 * 1024;
const NO_COMPUTER = 'Няма такъв компютър.';
export const OS = oneOf('windows', 'macos', 'linux');
export const CAPS = { type: 'array', minItems: 1, maxItems: CAPABILITIES.length, items: oneOf(...CAPABILITIES) };
const PATHS = { type: 'array', maxItems: 100, items: line(1000) };

const CLOUD_STEPS = {
  browser_open: 'browser_open', browser_read: 'browser_read', browser_click: 'browser_click', browser_type: 'browser_type', browser_screenshot: 'browser_screenshot',
  cloud_run: 'run', cloud_process: 'run', cloud_screen: 'screen', cloud_input: 'input', cloud_file_list: 'file_list', cloud_file_read: 'file_read', cloud_file_write: 'file_write', cloud_file_delete: 'file_delete',
};

/** Only the owner's own computer has a queue of commands. What was done on the cloud one is in the activity log; of the input only the words that say where. */
async function cloudCommands(store, computer) {
  const { items } = await store.list('activity', { where: { type: 'tool_call', tool: { in: Object.keys(CLOUD_STEPS) } }, order: [['at', 'desc']], limit: 20 });
  return items.map((a) => {
    const { command, path, url } = a.input ?? {};
    return {
      id: a.id, computer_id: computer.id, run_id: a.run_id, action: CLOUD_STEPS[a.tool], input: { ...(command && { command }), ...(path && { path }), ...((url ?? a.targets?.[0]) && !command && !path && { url: url ?? a.targets[0] }) },
      status: a.ok ? 'done' : 'failed', error: null, by: 'agent', expires_at: null, created_at: a.at, updated_at: a.at,
    };
  });
}

/** A device speaks only for itself. */
function ownDevice({ principal, params }) {
  if (principal.kind === 'device' && principal.computer_id !== params.id) throw new KapkaError('forbidden', 'the token of another computer');
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;
  const known = ({ services: { store }, params }) => mine(store, 'computers', params.id, NO_COMPUTER);

  add('GET', '/v1/computers', async ({ services: { computers } }) => {
    await computers.cloud();
    return ok({ items: (await computers.list()).map(shape.computer) });
  });

  for (const name of ['start', 'stop']) {
    add('POST', `/v1/computers/cloud/${name}`, async ({ services: { computers } }) => ok({ computer: shape.computer(await computers[name]((await computers.cloud()).id)) }), { body: EMPTY });
  }

  add('GET', '/v1/computers/:id', async (ctx) => {
    await known(ctx);
    const { store, computers } = ctx.services;
    const computer = await computers.get(ctx.params.id);
    const [viewer, screen, commands] = await Promise.all([
      computers.viewer(computer.id), computer.last_screen_file_id ? store.get('files', computer.last_screen_file_id) : null,
      computer.kind === 'cloud' ? cloudCommands(store, computer) : store.list('computer_commands', { where: { computer_id: computer.id }, order: [['created_at', 'desc']], limit: 20 }).then((got) => got.items),
    ]);
    return ok({ computer: shape.computer(computer), viewer: { url: viewer.url }, last_screen: screen && !screen.deleted_at ? shape.file(screen) : null, recent_commands: commands.map(shape.command) });
  });

  add('GET', '/v1/computers/:id/files', async (ctx) => {
    await known(ctx);
    const { path = '' } = readQuery(ctx.url, { path: 'text' });
    const found = await ctx.services.computers.files(ctx.params.id, path);
    return ok({ path: found.path, items: found.items.map(({ name, kind, size, modified }) => ({ name, kind, size, modified })) });
  });

  for (const [name, control] of [['take-over', 'owner'], ['hand-back', 'agent']]) {
    add('POST', `/v1/computers/:id/${name}`, async (ctx) => {
      await known(ctx);
      return ok({ computer: shape.computer(await ctx.services.computers.takeOver(ctx.params.id, control)) });
    }, { body: EMPTY });
  }

  // what is typed here is neither kept nor logged, and an error does not repeat it
  add('POST', '/v1/computers/:id/input', async (ctx) => {
    await known(ctx);
    const { png, width, height } = await ctx.services.computers.ownerInput(ctx.params.id, await ctx.body());
    return ok({ screenshot_b64: toBase64(png), width, height });
  }, { body: INPUT_ACTION_SCHEMA });

  add('GET', '/v1/computers/:id/screen', async (ctx) => {
    await known(ctx);
    const { png } = await ctx.services.computers.screen(ctx.params.id);
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Content-Length': String(png.length), 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store' } });
  });

  add('POST', '/v1/computers/:id/browser/clear', async (ctx) => {
    await known(ctx);
    await ctx.services.computers.clearBrowser(ctx.params.id, (await ctx.body()).origin);
    return ok({ ok: true });
  }, { body: closed([], { origin: line(500) }) });

  // ---------- the owner's own computer ----------

  add('POST', '/v1/computers/local/register', async ({ services: { computers }, body }) => {
    const { computer, pairing_code } = await computers.registerLocal(await body());
    return ok({ computer: shape.computer(computer), pairing_code }, 201);
  }, { body: closed(['name', 'os', 'capabilities'], { name: line(100), os: OS, capabilities: CAPS }) });

  add('POST', '/v1/computers/:id/confirm', async (ctx) => {
    await known(ctx);
    return ok({ computer: shape.computer(await ctx.services.computers.confirmPairing(ctx.params.id)) });
  }, { body: EMPTY });

  add('PATCH', '/v1/computers/:id', async (ctx) => {
    await known(ctx);
    return ok({ computer: shape.computer(await ctx.services.computers.update(ctx.params.id, await ctx.body())) });
  }, {
    body: closed([], { name: line(100), allowed_roots: PATHS, allowed_apps: PATHS, settings: closed([], { browser: bool, network: bool, computer_use: bool, prevent_sleep: bool }) }),
  });

  // skills kept as files on that computer: read now, accepted only as exactly the text that was read
  add('GET', '/v1/computers/:id/skills', async (ctx) => {
    await known(ctx);
    return ok(await ctx.services.localSkills.list(ctx.params.id));
  });

  add('POST', '/v1/computers/:id/skills', async (ctx) => {
    await known(ctx);
    return ok({ skill: await ctx.services.localSkills.accept(ctx.params.id, await ctx.body()) });
  }, { body: closed(['name', 'sha256'], { name: { type: 'string', pattern: '^[a-z0-9-]{3,40}$' }, sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' } }) });

  add('POST', '/v1/computers/:id/revoke', async (ctx) => {
    ownDevice(ctx);
    await known(ctx);
    return ok({ computer: shape.computer(await ctx.services.computers.revoke(ctx.params.id)) });
  }, { auth: ['owner', 'device'], body: CONFIRM });

  add('POST', '/v1/computers/:id/heartbeat', async (ctx) => {
    ownDevice(ctx);
    const { commands, config, tasks } = await ctx.services.computers.heartbeat(ctx.params.id, await ctx.body(), { signal: ctx.req.signal });
    return ok({ commands: commands.map(shape.order), ...(config && { config }), tasks });
  }, {
    auth: 'device', max_bytes: 8 * MB,
    body: closed(['status', 'config_version'], {
      status: oneOf('ready', 'busy'), config_version: whole(0, 2147483647), current: closed([], { url: text(8000), title: text(4000) }), screenshot_b64: text(8 * MB),
      confirmed_apps: { type: 'array', maxItems: 50, items: text(1000) },
    }),
  });

  add('POST', '/v1/computers/:id/commands/:cmd/result', async (ctx) => {
    ownDevice(ctx);
    const answer = await ctx.body();
    if (answer.file_b64 !== undefined && !fromBase64(answer.file_b64)) throw new KapkaError('bad_request', 'file_b64 cannot be read');
    await ctx.services.computers.commandResult(ctx.params.cmd, answer, { computer_id: ctx.principal.computer_id });
    return ok({ ok: true });
  }, {
    auth: 'device', max_bytes: 36 * MB,
    body: closed(['ok'], { ok: bool, result: { type: ['object', 'null'] }, error: { type: ['string', 'null'], maxLength: 4000 }, file_b64: text(35 * MB), mime: text(200) }),
  });
}
