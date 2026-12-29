// Staff-only, manually started smoke test. Never request or display credentials.
import { dotApiId } from "./ted-dot-workspace.mjs?v=27chatgpt27-lg43";

function valid(text, answer) {
  if (text.length>48) return false;
  const number=text.trim().match(/^(\*\*|)([0-9]+)(?:[.,]0+)?\1\.?$/);
  return !!number && number[2]===String(answer);
}

export async function openCheck() {
  await window.ND.ready();
  const owner = window.ND.user?.id;
  if (!owner || location.hash !== "#ted-check" || document.getElementById("nd-chat-check")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "nd-chat-check";
  dialog.setAttribute("aria-labelledby","nd-check-title");
  dialog.innerHTML = `
    <style>
      #nd-chat-check {box-sizing:border-box;width:min(94vw,480px);max-height:88dvh;overflow:auto;padding:21px;border-radius:26px;
        background:linear-gradient(148deg,#153f90,#071b44);color:white;border:1px solid #ffffff59;
        font:16px/1.45 system-ui,sans-serif;box-shadow:0 12px 50px #00102b55;margin:auto;text-align:left;}
      #nd-chat-check::backdrop {background:#08183dab;backdrop-filter:blur(8px)}
      #nd-chat-check h2 {margin:0 0 8px;color:white;font:700 22px/1.25 system-ui,sans-serif}
      #nd-chat-check p {margin:8px 0 14px;color:#e3ecff;font-size:15px}
      #nd-chat-check article {background:#ffffff12;border:1px solid #ffffff33;padding:12px;border-radius:16px;margin:9px 0;overflow-wrap:anywhere}
      #nd-chat-check b {display:block;margin-bottom:4px;color:#fff}
      #nd-chat-check output {display:block;margin-top:8px;font-weight:600;color:#d9e7ff;white-space:pre-wrap}
      #nd-chat-check output[data-pass=true] {color:#8df2ce}
      #nd-chat-check output[data-pass=false] {color:#ffd2af}
      #nd-chat-check footer {display:flex;gap:8px;align-items:center;margin-top:14px;position:sticky;bottom:-21px;background:#0b2559;padding:12px 0 18px;box-shadow:0 12px 0 12px #0b2559}
      #nd-chat-check button {font:600 16px system-ui;color:#fff;background:#ffffff1a;border:1px solid #ffffff5c;padding:11px 15px;min-height:46px;border-radius:16px;cursor:pointer}
      #nd-chat-check button[data-start] {flex:1;background:#1253df}
      #nd-chat-check button:disabled {opacity:.6}
      #nd-chat-check small {color:#cddfff}
    </style>
    <h2 id="nd-check-title">Проверка на чата и DOT</h2>
    <p>Три пробни въпроса към Onyx. Няма да се променят записи в CRM. Отговорите се виждат тук. В техническия дневник записваме номера на проверката и статуса на всяка стъпка.</p>
    <section aria-live="polite"></section>
    <p data-status role="status">Остави прозореца отворен до края на проверката.</p>
    <small></small>
    <footer><button type="button" data-close>Затвори</button><button type="button" data-start disabled>Стартирай</button></footer>`;
  document.body.append(dialog);
  const start = dialog.querySelector("[data-start]");
  const close = dialog.querySelector("[data-close]");
  const status = dialog.querySelector("[data-status]");
  const section = dialog.querySelector("section");
  let controller;
  const current = () => dialog.open && window.ND.user?.id === owner;
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    controller?.abort();
    dialog.remove();
    if (location.hash === "#ted-check") history.replaceState(null,"",location.pathname + location.search);
  };
  dialog.showModal();
  const questions = await fetch("/mobile/ted-check.json?v=1",{cache:"no-store"}).then(r=>r.ok ? r.json() : null).catch(()=>null);
  if (!current()) return;
  if (!questions || !window.NDAsh?.supportsChatCheck || !window.NDAsh.askOnyx) {
    status.textContent = "Проверката не се зареди. Презареди страницата.";
    return;
  }
  const tests = [["chat","Чат",43],["context","Продължение",51],["dot","DOT",17]].map(([step,title,answer])=>{
    const row = document.createElement("article");
    const heading = document.createElement("b");
    const output = document.createElement("output");
    heading.textContent = title;
    row.append(heading, questions[step], output);
    section.append(row);
    return {step,answer,output};
  });
  start.disabled = false;
  start.onclick = async () => {
    if (!current() || start.disabled) return;
    start.disabled = true;
    start.textContent = "Проверявам…";
    close.textContent = "Спри";
    const run = crypto.randomUUID().replaceAll("-","").slice(0,12);
    dialog.querySelector("small").textContent = "Проверка № " + run;
    let passed=0, first="", storageIssue=false;
    for (const {output} of tests) { output.textContent=""; delete output.dataset.pass; }
    for (const {step,answer,output} of tests) {
      if (!current()) return;
      if (step === "context" && !first) {
        output.textContent = "Пропуснато поради липса на верен първи отговор.";
        continue;
      }
      status.textContent = "Изчаквам отговор от Onyx…";
      output.textContent = "Изпращам…";
      controller = new AbortController();
      const signal = controller.signal;
      const timer = setTimeout(()=>controller.abort(),105000);
      try {
        const options = {signal, chatCheck:{step,run},onWait: state=>{
          if (current()) output.textContent=state==="reconnecting"?"Възстановявам връзката…":"Изчаквам отговор…";
        }};
        if (step==="dot") {
          const tk = await window.NDAsh.token();
          const response = await fetch("/api/agents",{headers:{Authorization:"Bearer "+tk},cache:"no-store",signal});
          const data = await response.json();
          const rows = data.agents || data.items || data.data;
          const agents = Array.isArray(rows) ? rows.filter(a=>a && !a.hidden && dotApiId(a)) : [];
          const agent = agents.find(a=>/^(onyx 7\.3|dot|deepShark)$/i.test(a.name)) || agents[0];
          if (!response.ok || data.ok===false || data.fallback || !agent) {
            output.dataset.pass="false";
            output.textContent="Не е намерен достъпен DOT на сървъра.";
            continue;
          }
          options.dot=dotApiId(agent);
          options.dotName=agent.name;
          options.dotDescription=agent.system_prompt;
        }
        if (!current()) return;
        if (signal.aborted) throw new Error("timeout");
        const messages = step === "context" ? [{role:"user",text:questions.chat},{role:"assistant",text:first}] : [];
        messages.push({role:"user",text:questions[step]});
        const r = await window.NDAsh.askOnyx(messages,options);
        if (!current()) return;
        if (r?.historyUnavailable) storageIssue=true;
        const text = String(r?.text || "").trim();
        const ok = !!r?.ok && valid(text,answer);
        if (ok) { passed++; if(step==="chat") first=text; }
        output.dataset.pass=String(ok);
        output.textContent = signal.aborted ? "Времето за отговор изтече." :
          !r?.ok ? String(r?.error || "Неуспешна връзка с Onyx.").slice(0,280) :
          (ok ? "✓ " : "Очаквах "+answer+". Получих ") + (text.slice(0,300) || "празен отговор");
      } catch {
        if (current()) { output.dataset.pass="false"; output.textContent="Връзката не се осъществи."; }
      } finally { clearTimeout(timer); controller=null; }
    }
    if (!current()) return;
    status.textContent = passed+" от 3 успешни проверки." + (storageIssue?" Хранилището за резултати е недостъпно.":"");
    close.textContent = "Затвори";
    start.textContent = "Повтори";
    start.disabled = false;
    dialog.scrollTop = dialog.scrollHeight;
  };
}
