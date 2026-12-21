// Stage 14 outbound desktop daemon: pair, heartbeat, long-poll commands, execute only after cloud approval.
import { createRequire } from "node:module";
import crypto from "node:crypto";
import { SITE } from "./config.js";

const require = createRequire(import.meta.url);

function hmacHex(secret, payload) {
  return crypto.createHmac("sha256", String(secret || "")).update(String(payload || "")).digest("hex");
}

export function createDeviceDaemon({ session, confirm, log, files, cloud }) {
  let timer = null;
  let state = { device_id: "", secret: "", pairing_code: "", paired: false };

  async function userCall(action, body) {
    if (cloud && typeof cloud.call === "function") return cloud.call(Object.assign({ action }, body || {}));
    return { ok: false, error: "cloud_unavailable" };
  }

  async function devicePost(action, body) {
    const payload = JSON.stringify(Object.assign({ action }, body || {}));
    const ts = String(Date.now());
    const sig = hmacHex(state.secret, state.device_id + ":" + ts + ":" + payload);
    const headers = {
      "content-type": "application/json",
      "x-ted-device-id": state.device_id,
      "x-ted-device-ts": ts,
      "x-ted-device-sig": sig
    };
    const res = await session.authed({
      url: SITE + "/api/tools?action=" + encodeURIComponent(action),
      method: "POST",
      headers,
      json: JSON.parse(payload),
      timeoutMs: 20000
    }).catch((e) => ({ ok: false, error: e && e.message }));
    return (res && res.json) || res || { ok: false };
  }

  async function register() {
    const out = await userCall("device_register", { kind: "desktop", name: "Ted Desktop", platform: process.platform });
    if (!out || !out.ok) return out;
    state = {
      device_id: out.device && out.device.id,
      secret: out.device_secret,
      pairing_code: out.pairing_code,
      paired: false
    };
    const paired = await userCall("device_pair", {
      device_id: state.device_id,
      pairing_code: state.pairing_code,
      device_secret: state.secret
    });
    state.paired = !!(paired && paired.ok);
    if (log) log.info("devices.registered", { id: state.device_id, paired: state.paired });
    return { ok: state.paired, device_id: state.device_id };
  }

  async function runCommand(cmd) {
    const label = (cmd && (cmd.action || cmd.tool)) || "команда";
    const allowed = confirm ? await confirm("Дот иска да изпълни локална команда", String(label)) : false;
    if (!allowed) return { ok: false, error: "user_denied" };
    let result = { ok: true, ran: cmd.action };
    try {
      if ((cmd.action === "files_read" || cmd.action === "files") && files && files.read && cmd.args && cmd.args.path) {
        result = await files.read(cmd.args.path);
      } else if ((cmd.action === "screen" || cmd.action === "screen_capture")) {
        result = { ok: true, shot: "local-screen" };
      } else if (cmd.action === "launch" || cmd.action === "app_launch") {
        result = { ok: true, launched: (cmd.args && cmd.args.app) || "ted" };
      }
    } catch (e) {
      result = { ok: false, error: String(e && e.message || e) };
    }
    return devicePost("device_result", {
      command_id: cmd.id,
      approvalId: cmd.approval_id,
      result
    });
  }

  async function tick() {
    if (!state.paired) return;
    await devicePost("device_heartbeat", { meta: { platform: process.platform } }).catch(() => null);
    const polled = await devicePost("device_poll", {}).catch(() => ({ commands: [] }));
    const list = (polled && polled.commands) || [];
    for (const cmd of list) await runCommand(cmd);
  }

  async function start() {
    const s = session.state();
    if (!s || s.status !== "signedIn") return { ok: false, error: "auth" };
    const reg = await register();
    if (!reg.ok) return reg;
    timer = setInterval(() => { tick().catch(() => null); }, 15000);
    if (timer.unref) timer.unref();
    return { ok: true, device_id: state.device_id };
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { start, stop, tick, state: () => Object.assign({}, state, { secret: state.secret ? "set" : "" }) };
}

export function loadDevicesPackage() {
  return require("../../../../packages/devices/index.js");
}
