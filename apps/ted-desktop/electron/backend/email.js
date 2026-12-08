// The confirmation accepts one immutable server draft, identified by the preview card.

export const isEmailDraftId = (id) => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);

const clip = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);

function recipient(to) {
  if (to && typeof to === "object") {
    const email = clip(to.email, 160);
    const name = clip(to.name, 120);
    return name && email ? `${name} <${email}>` : email || name;
  }
  return clip(to, 200);
}

function attachmentLine(attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  if (!list.length) return "Прикачени файлове: няма";
  const names = list.slice(0, 8).map((a) => clip(a && typeof a === "object" ? a.name : a, 80)).filter(Boolean);
  const more = list.length > names.length ? ` и още ${list.length - names.length}` : "";
  return `Прикачени файлове (${list.length}): ${names.join(", ")}${more}`;
}

export function createEmail({ tools, confirm }) {
  let sending = false; // blocks a double click while the dialog or the request is open

  async function confirmSend(args) {
    const a = args && typeof args === "object" ? args : {};
    const draftId = a.draft_id;
    if (!isEmailDraftId(draftId)) return { ok: false, error: "Черновата няма валиден номер. Помолете Тед да я подготви отново." };
    const to = recipient(a.to);
    if (!to) return { ok: false, error: "Липсва получател на имейла." };
    if (sending) return { ok: false, error: "Имейлът вече се изпраща – изчакайте." };
    sending = true;
    try {
      const detail = [
        `До: ${to}`,
        `Тема: „${clip(a.subject, 200) || "(без тема)"}“`,
        attachmentLine(a.attachments),
        "",
        "Потвърждавате изпращането на тази чернова.",
      ].join("\n");
      const yes = await confirm("Изпращане на имейл", detail, { okLabel: "Изпрати", cancelLabel: "Отказ" });
      if (!yes) return { ok: false, canceled: true }; // no network call at all

      const r = await tools.call("email.send", { draft_id: draftId, confirm: true });
      if (r.ok) return { ok: true, result: r.result };
      // maybeExecuted: the request left this computer and its outcome is unknown - the e-mail may have been sent.
      if (r.status === 409) return { ok: false, error: r.error, code: r.code, maybeExecuted: true };
      const error = !r.maybeExecuted
        ? /^Имейлът не е изпратен/.test(r.error || "") ? r.error : `Имейлът не е изпратен: ${r.error || "грешка"}`
        : r.code === "http"
          ? `Не е ясно дали имейлът е изпратен: сървърът върна грешка (HTTP ${r.status || "5xx"}), а писмото може вече да е тръгнало. Отговор на сървъра: ${r.error || "няма"}. Проверете изпратените си писма, преди да опитате отново.`
          : "Не е ясно дали имейлът е изпратен (връзката прекъсна, преди сървърът да отговори). Проверете, преди да опитате отново.";
      return { ok: false, error, code: r.code, maybeExecuted: !!r.maybeExecuted };
    } finally {
      sending = false;
    }
  }

  return { confirmSend };
}
