// Начало: отваря хранилището, подготвя Тед при първо влизане, пренася старото и показва екраните.
import { startHost } from './ted-host.js';
import { startApp } from './app.js';
import { carryOver, readOld } from './ted-migrate.js';
import { checkOnyx, onSignIn, watchOnyx } from './onyx.js';
import { startCrm, watchCrm } from './crm.js';
import { askSignIn } from './ui/onyx-signin.js';

const GUIDE = 'Отговаряй на български, кратко и делово. Сумите са в евро.';
const boot = document.querySelector('.boot p');
async function open() {
  const host = await startHost();
  const token = await host.getToken();
  const call = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(answer.error?.message ?? `HTTP ${res.status}`), { status: res.status, user_message: answer.error?.user_message });
    return answer;
  };
  const old = readOld();
  const me = await call('GET', '/v1/agent').catch((e) => { if (e.status === 404) return null; throw e; });
  if (!me || me.agent.state === 'setup') {
    const s = old?.settings ?? {};
    const about = [String(s.instructions || GUIDE).trim(), s.work ? `Работата на собственика: ${s.work}.` : ''].filter(Boolean).join('\n').slice(0, 8000);
    await call('POST', '/v1/agent/setup', { name: 'Тед', look: { kind: 'ted' }, color: 'coral', timezone: 'Europe/Sofia', custom_instructions: about, ...(s.nick ? { display_name: String(s.nick).slice(0, 80) } : {}) });
  }
  let moved = null;
  if (old && host.saved) {
    if (boot) boot.textContent = 'Пренасям разговорите ти…';
    moved = await carryOver({ old, store: host.owner, call, ...(await host.marks('migrated')) });
  }
  onSignIn(askSignIn);
  const app = startApp({ getToken: host.getToken });
  const show = (s) => app.state.set('onyx', s);
  watchOnyx(show);
  watchCrm((s) => app.state.set('crm', s));
  startCrm();
  void checkOnyx().then((s) => { show(s); if (s === 'signin') void askSignIn(); });
  const say = (text, kind) => import('./ui/components.js').then(({ toast }) => toast({ text, kind }));
  if (!host.saved) say('Браузърът не пази данни за тази страница. След презареждане всичко се губи.', 'error');
  else if (moved?.failed) say(`Част от старото не се пренесе (${moved.failed}). Ще опитам пак при следващото отваряне.`, 'error');
  else if (moved && Object.values(moved).some(Boolean)) say(`Пренесох от предишния Тед: ${moved.chats} разговора, ${moved.memory} спомена, ${moved.tasks} задачи, ${moved.cases} казуса.`, 'ok');
  return { ...app, host };
}
globalThis.ted = open();
globalThis.ted.catch((e) => {
  console.error(e);
  if (boot) boot.textContent = e.user_message || 'Тед не можа да се отвори. Презареди страницата.';
});
