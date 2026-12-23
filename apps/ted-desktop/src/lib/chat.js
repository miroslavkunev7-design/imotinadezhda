// Pure conversation logic: what is sent, how real results are summarised, when an e-mail card is live.
import { AFFIRM, AFFIRM_START, ASKS_TO_SEND, DRAFT_TTL_MS, INTERRUPTED_TEXT, RG_SIGNIN_CODES, SESSION_CUT_PLAIN_TEXT, SESSION_CUT_TEXT } from "./consts.js";

const cap = (t, n) => String(t || "").slice(0, n);

// Text of an earlier message as it goes into the history (attachments only by name).
export function histText(m) {
  if (m.role !== "user") return String(m.text || "");
  return m.hist || m.text || "";
}

// A question whose answer did not arrive cleanly (stopped, failed, cut by a restart or the end of the session, no
// text) is never sent again as a fresh instruction: the model would run a CRM write a second time. It goes into the
// history marked, so the model knows it may already have been done (findings 0.1.11).
export const UNANSWERED_NOTE = "[Въпрос без отговор (спрян или грешка) – може вече да е изпълнен, не го изпълнявай отново]: ";
// The answer of the user message at index i: the next assistant message (local ones skipped) before the next question.
export function answerOf(list, i) {
  for (let k = i + 1; k < list.length; k++) {
    const x = list[k];
    if (!x || x.local) continue;
    if (x.role === "user") return null;
    if (x.role === "assistant") return x;
  }
  return null;
}
export const answeredCleanly = (a) => !!a && !a.error && !a.stopped && !a.interrupted && !a.streaming && !!String(a.text || "").trim();

// Earlier turns for the server engine: only real exchanged messages, the first one from the employee.
export function serverHistory(prior, max = 14) {
  const out = [];
  prior.forEach((m, i) => {
    if (m.local || m.error || m.streaming || !String(histText(m)).trim()) return;
    if (m.role === "user") out.push({ role: "user", text: cap((answeredCleanly(answerOf(prior, i)) ? "" : UNANSWERED_NOTE) + histText(m), 8000) });
    else out.push({ role: "assistant", text: cap(histText(m), 8000) });
  });
  const last = out.slice(-max);
  while (last.length && last[0].role !== "user") last.shift();
  return last;
}

// The CRM writes and files an earlier Real GPT answer really did (its agent steps), added to its turn in the history
// (0.1.12): an answer cut by a limit or by length can end with text that does not mention them („Ще създам клиента.“,
// „Търсенето спря на лимита…“), and „Продължи“ would otherwise run the same write a second time.
export function doneNote(m) {
  const steps = m && m.agent && Array.isArray(m.agent.steps) ? m.agent.steps : [];
  const label = (x) => cap(x.label, 120);
  const done = steps.filter((x) => x && x.mutating && x.status === "ok").map(label);
  const maybe = steps.filter((x) => x && x.mutating && x.status === "fail" && /може да е изпълнено/.test(String(x.detail || ""))).map(label);
  const list = (a) => a.slice(0, 12).join("; ") + (a.length > 12 ? ` и още ${a.length - 12}` : "");
  return (done.length ? `\n\n[Изпълнено в този отговор: ${list(done)}]` : "") + (maybe.length ? `\n\n[Може да е изпълнено (неясен резултат): ${list(maybe)}]` : "");
}

// Photos of earlier questions re-sent in „само текст“ mode (review F6): at most this many in all, and this many base64
// characters next to the current question's own photos (MAIN refuses more than 28 MB of images in one request).
export const RG_HISTORY_IMAGES = 8;
export const RG_HISTORY_IMAGE_CHARS = 16 * 1024 * 1024;
const RG_IMAGE_CHARS_TOTAL = 24 * 1024 * 1024;

// Earlier turns for Real GPT: only exchanges answered by Real GPT itself. Answers of Ted's server can
// hold CRM data, which must not be forwarded to OpenAI just because the engine was switched mid-chat.
// `imagesOf(userMessage)` (text-only mode, review F6) gives the photos of an earlier question still held by this window
// ([{mime, data}]); they go with the newest questions first, so „а колко стаи има?“ still sees the photo of the question
// before. `usedChars`: base64 characters of the current question's own photos (they count toward the same limit).
export function rgHistory(prior, max = 20, imagesOf = null, usedChars = 0) {
  const out = [];
  const src = []; // the user message behind each entry (null for answers)
  for (let i = 0; i < prior.length; i++) {
    const m = prior[i];
    if (m.local || m.error || m.streaming || !String(histText(m)).trim()) continue;
    if (m.role === "assistant") { if (m.engine === "realgpt") { out.push({ role: "assistant", text: histText(m) + doneNote(m) }); src.push(null); } continue; }
    const next = answerOf(prior, i);
    if (next && next.engine === "realgpt") {
      const text = (answeredCleanly(next) ? "" : UNANSWERED_NOTE) + histText(m);
      // Files of earlier questions stay reachable by their store id (docs/CONTRACT.md §8.2), never by content.
      const ids = (m.files || []).map((f) => f && f.fileId).filter((id) => typeof id === "string").slice(0, 10);
      out.push(ids.length ? { role: "user", text, files: ids } : { role: "user", text });
      src.push(m);
    }
  }
  const keep = out.slice(-max);
  if (typeof imagesOf !== "function") return keep;
  const from = src.slice(-max);
  let left = Math.min(RG_HISTORY_IMAGE_CHARS, RG_IMAGE_CHARS_TOTAL - (Number(usedChars) || 0));
  let n = RG_HISTORY_IMAGES;
  for (let i = keep.length - 1; i >= 0 && n > 0 && left > 0; i--) {
    if (!from[i]) continue;
    const list = imagesOf(from[i]);
    const images = [];
    for (const im of Array.isArray(list) ? list : []) {
      const data = im && typeof im.data === "string" ? im.data : "";
      if (n <= 0) break;
      if (!data || typeof im.mime !== "string" || data.length > left) continue;
      images.push({ mime: im.mime, data });
      left -= data.length; n -= 1;
    }
    if (images.length) keep[i] = { ...keep[i], images };
  }
  return keep;
}

// What the „Модел“ menu shows after ted.realgpt.models(). An empty list is said plainly instead of an empty menu
// (review F4); a sign-in failure (token expired or revoked, plan use switched off) asks for the connection status once,
// so the composer shows „Продължи с ChatGPT“ (review F9). `again`: this load already followed such a refresh.
export const RG_NO_MODELS = "Акаунтът не върна модели за външни програми.";
export function rgModelsView(r, again) {
  if (r && r.ok) {
    const models = Array.isArray(r.models) ? r.models : [];
    return { models, err: models.length ? "" : RG_NO_MODELS, refresh: false };
  }
  return { models: [], err: (r && r.error) || "Моделите на Real GPT не се заредиха.", refresh: again !== true && !!r && RG_SIGNIN_CODES.includes(r.code) };
}

// The chosen model is no longer in the account's list (plan changed, model retired): sending would only fail with
// „модел не е наличен“ (review F3). An empty or unloaded list proves nothing, so it never blocks.
export const rgModelGone = (models, slug) =>
  Array.isArray(models) && models.length > 0 && !!slug && !models.some((m) => m && m.slug === slug);

// Real GPT refusals that a second identical try cannot change (review F19): the account is not eligible, the
// connection's settings were refused, access is restricted.
export const RG_NO_RETRY_CODES = ["not_eligible", "config", "forbidden"];

// Whether a failed answer offers „Опитай отново“. `n8nOn`: сега е избран агент от n8n, значи опитът няма да е към Onyx.
export function retryOffered(m, n8nOn) {
  const e = m && m.error;
  if (!e || !m.retry || e.code === "invalid") return false;
  const rg = m.engine === "realgpt";
  // "auth" of Ted's server = the CRM session (sign in again); Real GPT's "auth" says „Опитайте отново“ – it gets the button.
  if (e.code === "auth" && !rg) return false;
  // Onyx не е настроен, ключът му не се приема или въпросът е твърде дълъг: същият опит ще даде същото.
  if (/^onyx_(?:not_configured|auth|too_long)$/.test(e.code || "")) return !!n8nOn;
  if (rg && (e.code === "usage_limit" || e.code === "tools_unsupported" || RG_SIGNIN_CODES.includes(e.code) || RG_NO_RETRY_CODES.includes(e.code))) return false;
  return true;
}

// True when an answer changed CRM data (a successful mutating server action or an approved/finished agent write):
// regenerating or editing the question above it must ask first, like a retry after an unclear result.
export function answerChanged(m) {
  if (!m || m.role !== "assistant") return false;
  if ((m.actions || []).some((a) => a && a.ok && a.mutating)) return true;
  const steps = (m.agent && Array.isArray(m.agent.steps)) ? m.agent.steps : [];
  return steps.some((s) => s && s.mutating && (s.status === "ok" || s.status === "run" || s.status === "wait")) || m.emailState === "sent";
}

// The assistant message the server will see as the previous one: the same filter as serverHistory().
export const lastAssistant = (messages) =>
  [...messages].reverse().find((m) => m.role === "assistant" && !m.local && !m.error && !m.streaming && String(histText(m)).trim()) || null;

// Header of the actions card, from the real per-step results the server returned.
export function actionsSummary(actions) {
  const ok = actions.filter((a) => a.ok).length;
  const status = ok === actions.length ? "succeeded" : ok === 0 ? "failed" : "partially_succeeded";
  const label = { succeeded: "Изпълнено", partially_succeeded: "Частично изпълнено", failed: "Неуспешно" }[status];
  return { status, label, changed: actions.some((a) => a.ok && a.mutating) };
}

// The newest e-mail preview over all local chats: only that one can be the server's current draft.
export function newestEmailId(chats) {
  let best = null;
  for (const c of chats) for (const m of c.messages) if (m.email && (!best || m.time > best.time)) best = m;
  return best ? best.id : null;
}

// Per-profile e-mail watermark (kept in settings, so deleted or temporary chats cannot bring an old card back):
// previewAt = newest reply that prepared a draft, sentAt = newest send, unsureAt = newest server request that
// ended without a clear result (it may have prepared a draft that no card shows).
export const EMPTY_MARK = { previewAt: 0, sentAt: 0, unsureAt: 0 };
export function readMark(v) {
  const o = v && typeof v === "object" ? v : {};
  const n = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0);
  return { previewAt: n(o.previewAt), sentAt: n(o.sentAt), unsureAt: n(o.unsureAt) };
}
// Watermark fields raised by one server reply (ok or failed) that arrived at `at`.
export function markFromReply(r, at) {
  if (!r || !r.ok) return r && r.maybeExecuted ? { unsureAt: at } : {};
  const acts = Array.isArray(r.actions) ? r.actions : [];
  const out = {};
  if (r.email || acts.some((a) => a && a.ok && a.tool === "email.preview")) out.previewAt = at;
  if (acts.some((a) => a && a.ok && a.tool === "email.send")) out.sentAt = at;
  return out;
}
export const raiseMark = (mark, fields) => {
  const m = readMark(mark);
  for (const k of Object.keys(EMPTY_MARK)) if (fields && Number(fields[k]) > m[k]) m[k] = Number(fields[k]);
  return m;
};

// null when the card may be sent, otherwise the Bulgarian reason why its button is off.
export function emailBlock(m, newestId, at = Date.now(), mark = EMPTY_MARK) {
  const w = readMark(mark);
  if (m.emailState === "sent") return "Имейлът вече е изпратен.";
  if (m.emailState === "unknown") return "Не е ясно дали имейлът е изпратен. Проверете изпратените си писма, преди да опитате отново с нова чернова.";
  if (!m.email || !m.email.can_send) return "Няма настроена поща за изпращане.";
  if (m.id !== newestId || m.time < w.previewAt) return "Има по-нова чернова. Изпраща се само последната подготвена.";
  if (m.time < w.sentAt) return "След тази чернова Тед вече изпрати имейл. Помолете Тед да подготви писмото отново.";
  if (m.time < w.unsureAt) return "След тази чернова заявка към Тед завърши без ясен резултат и може да е подготвила друга чернова. Помолете Тед да покаже черновата отново.";
  if (at - m.time > DRAFT_TTL_MS) return "Черновата е по-стара от 6 часа и вече не се пази на сървъра. Помолете Тед да я подготви отново.";
  return null;
}

// A typed reply that the server could take as "send the e-mail" never goes to the server.
// The server sends the latest draft on a bare "да" after a question „…изпратя ли?“ (fast path), and its model may
// call email.send on any other confirmation. In a case chat the server rebuilds the history from case memory
// (every chat, device and user of that case), so the local last message proves nothing there.
// -> null (send normally) | {kind:"confirm", id} (native confirmation of that card) | {kind:"block", text}.
export const AFFIRM_BLOCK_TEXT = "Това съобщение не е изпратено към Тед: отговор, който започва с потвърждение („да“, „ок“, „изпрати“…), " +
  "сървърът може да приеме като „изпрати имейла“ и да изпрати последната подготвена чернова без прозореца за потвърждение. " +
  "За да изпратите черновата, натиснете „✅ Да, изпрати“ под нея (ако я няма, помолете Тед да покаже черновата). " +
  "За промени напишете какво да се промени, без „да“ в началото (напр. „Смени темата на …“).";
export const AFFIRM_CASE_TEXT = "Това съобщение не е изпратено към Тед: в казус Тед вижда разговорите по казуса от всички чатове, устройства и колеги, " +
  "затова кратко потвърждение („да“, „ок“, „изпрати“…) може да бъде прието като „изпрати имейла“ за чернова, подготвена другаде. " +
  "Напишете изцяло какво искате, без „да“ в началото (напр. „Добави бележката към клиента“). Имейл се изпраща само с бутона „✅ Да, изпрати“ под черновата.";
// realgpt: the message goes to Real GPT, which has no CRM and cannot send mail; only a bare "да" under an e-mail
// card is still taken as "send this card" (through the native confirmation).
export function affirmGuard({ text, hasFiles = false, prior = [], inCase = false, newestId = null, mark = EMPTY_MARK, at = Date.now(), realgpt = false }) {
  const t = String(text || "");
  const strict = AFFIRM.test(t);
  if (!strict && (realgpt || !AFFIRM_START.test(t))) return null;
  if (realgpt) {
    const a = lastAssistant(prior);
    if (!a || !a.email || hasFiles) return null;
  }
  const lastA = lastAssistant(prior);
  const emailCtx = !!lastA && (!!lastA.email || ASKS_TO_SEND.test(lastA.text || ""));
  if (!emailCtx && !inCase) return null;
  if (strict && !hasFiles && lastA && lastA.email) {
    const block = emailBlock(lastA, newestId, at, mark);
    return block ? { kind: "block", text: "Нищо не е изпратено. " + block } : { kind: "confirm", id: lastA.id };
  }
  return { kind: "block", text: emailCtx ? AFFIRM_BLOCK_TEXT : AFFIRM_CASE_TEXT };
}

// Follow-up message after ted.email.confirmSend, built ONLY from the returned result.
export function emailResult(r) {
  if (r && r.ok) {
    const x = r.result && typeof r.result === "object" ? r.result : {};
    if (x.sent) {
      const names = (Array.isArray(x.attachments) ? x.attachments : []).map((a) => (a && typeof a === "object" ? a.name : a)).filter(Boolean);
      return {
        state: "sent",
        text: "✔ Изпратено до " + (x.to_name ? x.to_name + " <" + x.to + ">" : x.to) + (x.from ? " от " + x.from : "") + (x.via ? " (" + x.via + ")" : "") + "." +
          (x.subject ? "\nТема: " + x.subject : "") + (names.length ? "\nПрикачени: " + names.join(", ") : ""),
      };
    }
    if (x.need_setup) {
      return { state: "setup", panel: "mail", text: (x.reason || "Няма настроена поща за изпращане.") + (x.mailto ? "\n[Изпрати от моята поща](" + x.mailto + ")" : "") };
    }
    return { state: "failed", text: "Имейлът не е изпратен: сървърът не потвърди изпращането." };
  }
  const error = String((r && r.error) || "грешка");
  if (r && r.maybeExecuted) return { state: "unknown", text: "⚠️ " + error };
  return { state: "failed", text: /^Имейлът не е изпратен/.test(error) ? error : "Имейлът не е изпратен: " + error };
}

export function recipientText(to) {
  if (to && typeof to === "object") return (to.name ? to.name + " " : "") + "<" + (to.email || "") + ">";
  return String(to || "");
}

export function chatMarkdown(chat) {
  const lines = ["# " + chat.title, ""];
  if (chat.caseTitle) lines.push("Казус: " + chat.caseTitle, "");
  for (const m of chat.messages) {
    if (m.role === "user") lines.push("**Вие:** " + (m.text || ""));
    else {
      lines.push("**Тед:** " + (m.text || (m.error ? "(грешка: " + m.error.text + ")" : m.stopped ? "(спряно)" : "")));
      if (m.actions && m.actions.length) lines.push("", "_Действия (статуси от сървъра):_ " + m.actions.map((a) => a.label + (a.ok ? " ✓" : " ✗")).join(", "));
    }
    lines.push("");
  }
  return lines.join("\n");
}

// Cut by code points, so an emoji at the limit is dropped whole instead of leaving a lone surrogate in the file name.
export const safeFileName = (title, ext) => (Array.from(String(title || "чат").replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").trim()).slice(0, 80).join("") || "чат") + "." + ext;

// A server request still marked `pending` when the chats were saved had no recorded answer: the program was
// closed, the session ended or the profile signed out meanwhile. It becomes an "interrupted" answer.
export function interruptedFor(userMsg, text = INTERRUPTED_TEXT) {
  return {
    id: "m_int_" + userMsg.id, role: "assistant", engine: "server", text: "", time: Number(userMsg.time) || 0, retry: userMsg.id,
    interrupted: true, error: { text, code: "interrupted", maybeExecuted: true },
  };
}

// A Real GPT answer that was still running with Ted's tools (agentOn) may have changed CRM data before it stopped.
export const interruptedAgent = (m, text = INTERRUPTED_TEXT) => ({ ...m, streaming: false, interrupted: true, error: { text, code: "interrupted", maybeExecuted: true } });
// What a still-streaming answer becomes when the chats are saved or loaded.
export const unfinished = (m, text) => (m.agentOn ? interruptedAgent(m, text) : { ...m, streaming: false, stopped: true });

// Normalised chats from the store: drops anything half-written by an older run.
// opts.sessionCut = ids of the question (server) / answer (Real GPT) that was running when the CRM session of this
// profile ended in this program: those say „Сесията приключи…“ instead of „…при затваряне“.
export function cleanChats(list, opts) {
  const cut = opts && opts.sessionCut instanceof Set ? opts.sessionCut : null;
  const why = (id) => (cut && cut.has(id) ? SESSION_CUT_TEXT : INTERRUPTED_TEXT);
  return (Array.isArray(list) ? list : []).filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages)).map((c) => {
    const messages = [];
    for (const m of c.messages) {
      if (!m || typeof m.id !== "string" || (m.role !== "user" && m.role !== "assistant")) continue;
      if (m.role === "user" && m.pending) {
        const { pending, ...rest } = m; // eslint-disable-line no-unused-vars
        messages.push(rest, interruptedFor(rest, why(rest.id)));
      } else if (m.streaming) messages.push(unfinished(m, why(m.id)));
      else if (cut && cut.has(m.id) && m.interrupted && m.error && m.error.text === INTERRUPTED_TEXT) messages.push({ ...m, error: { ...m.error, text: SESSION_CUT_TEXT } });
      // A Real GPT answer without Ted's tools that was saved as „stopped“ while the session ended: nobody pressed „Спри“
      // (0.1.12). No tools ran, so no „действия може да са изпълнени“ either.
      else if (cut && cut.has(m.id) && m.stopped && m.engine === "realgpt" && !m.agentOn) {
        const { stopped, ...rest } = m; // eslint-disable-line no-unused-vars
        messages.push({ ...rest, interrupted: true, error: { text: SESSION_CUT_PLAIN_TEXT, code: "interrupted" } });
      }
      // 0.1.13.4: a cloud-browser task of Дот that was running when Ted closed waits with „Продължи“.
      else if (m.cloud && m.cloud.status === "running") messages.push({ ...m, cloud: { ...m.cloud, status: "paused" } });
      else messages.push(m);
    }
    return { ...c, title: String(c.title || "Чат"), updatedAt: Number(c.updatedAt) || 0, messages };
  });
}

// Newest time of an interrupted answer (0 if none): such a request may have prepared an e-mail draft.
export const newestInterrupted = (chats) => chats.reduce((t, c) => c.messages.reduce((u, m) => (m.interrupted && m.time > u ? m.time : u), t), 0);
