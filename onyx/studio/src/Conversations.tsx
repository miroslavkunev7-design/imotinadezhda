import { FormEvent, useEffect, useState } from "react";
import { Agent, errorText } from "./api";
import { openConversation, removeConversation } from "./chat";
import { useConversation } from "./chatState";
import { agoWords, count } from "./format";
import { Icon } from "./icons";
import { Found, loadSessions, renameSession, searchSessions, Session, SESSION_LIMIT, sessionTitle, useSessions } from "./sessions";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Modal, Spinner, useAction } from "./ui";

const SEARCH_FROM = 2;
const TYPING_MS = 350;

type ListProps = {
  agent: Agent;
  /** The person chose something, so the sheet over the chat can go away. */
  onChosen: () => void;
  onNew: () => void;
  onClose?: () => void;
};

/** The title of the open conversation, or an empty string for a new one. */
export function useOpenTitle(agentId: string): string {
  const { sessionId, lines } = useConversation(agentId);
  const { items } = useSessions(agentId);
  if (!sessionId) return "";
  const known = items?.find((item) => item.id === sessionId);
  return known ? sessionTitle(known.title) : sessionTitle(lines.find((line) => line.role === "user")?.text);
}

/** What was said in the conversations is searched on the server, once the person stops typing. */
function useSearch(agentId: string, query: string) {
  const [state, setState] = useState<{ query: string; items: Found[]; error: string }>({ query: "", items: [], error: "" });
  const [turn, setTurn] = useState(0);
  const active = query.length >= SEARCH_FROM;
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = window.setTimeout(() => {
      searchSessions(agentId, query)
        .then((items) => current && setState({ query, items, error: "" }))
        .catch((err) => current && setState({ query, items: [], error: errorText(err) }));
    }, TYPING_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [agentId, query, active, turn]);
  const ready = active && state.query === query;
  return { searching: active && !ready, found: ready ? state.items : [], error: ready ? state.error : "", retry: () => setTurn((value) => value + 1) };
}

function Row({
  session,
  snippet,
  open,
  busy,
  onOpen,
  onRename,
  onDelete,
}: {
  session: Session;
  /** The words of the conversation that were searched for. */
  snippet?: string;
  open: boolean;
  busy: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const title = sessionTitle(session.title);
  const choose = (action: () => void) => () => {
    setMenu(false);
    action();
  };
  return (
    <li className={`rounded-xl transition-colors ${open ? "bg-onyx-700" : menu ? "bg-white/5" : "hover:bg-white/5"}`}>
      <div className="flex items-center">
        <button
          type="button"
          onClick={onOpen}
          aria-current={open ? "true" : undefined}
          className="min-h-14 min-w-0 flex-1 rounded-xl py-2 pl-3 text-left"
        >
          <span className="prose-text line-clamp-2 text-sm font-medium leading-snug text-slate-100">{title}</span>
          {snippet ? <span className="prose-text mt-0.5 line-clamp-3 text-xs leading-relaxed text-slate-300">{snippet}</span> : null}
          <span className="mt-0.5 block text-xs text-slate-400">
            {busy ? "отговаря…" : agoWords(session.updated_at || session.created_at)}
            {session.messages ? ` · ${count(session.messages, "съобщение", "съобщения")}` : ""}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
          aria-label={`Още за „${title}“`}
          title="Преименувай или изтрий"
          className="btn-icon text-slate-300 hover:text-slate-100"
        >
          <Icon name="more" />
        </button>
      </div>
      {menu ? (
        <div className="flex gap-1 px-1 pb-1">
          <button type="button" onClick={choose(onRename)} className="btn-quiet flex-1">
            Преименувай
          </button>
          <button type="button" onClick={choose(onDelete)} className="btn-quiet flex-1 text-rose-300 hover:text-rose-200">
            Изтрий
          </button>
        </div>
      ) : null}
    </li>
  );
}

function Rename({ agentId, session, onClose }: { agentId: string; session: Session; onClose: () => void }) {
  const [title, setTitle] = useState(session.title || "");
  const { busy, error, run } = useAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = title.trim();
    if (next && (await run("save", () => renameSession(agentId, session.id, next)))) onClose();
  }
  return (
    <Modal title="Преименувай разговора" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <Labeled label="Заглавие">
          {(id) => (
            <input id={id} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} data-focus className="field" />
          )}
        </Labeled>
        <ErrorNote message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-soft">
            Откажи
          </button>
          <button disabled={Boolean(busy) || !title.trim()} className="btn-primary">
            {busy ? <Spinner /> : null}
            Запази
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ConversationList({ agent, onChosen, onNew, onClose }: ListProps) {
  const { items, error } = useSessions(agent.id);
  const chat = useConversation(agent.id);
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<Session | null>(null);
  const [removing, setRemoving] = useState<Session | null>(null);
  const asked = query.trim();
  const search = useSearch(agent.id, asked);
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const named = (items || []).filter((item) => {
    const title = sessionTitle(item.title).toLowerCase();
    return words.every((word) => title.includes(word));
  });
  const snippets = new Map(search.found.map((item) => [item.session_id, item.snippet]));
  const said = search.found
    .filter((item) => !named.some((session) => session.id === item.session_id))
    .map((item): Session => items?.find((session) => session.id === item.session_id) || { id: item.session_id, title: item.title, updated_at: item.at });
  const shown = [...named, ...said];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-[3.75rem] items-center justify-between gap-2 pl-4 pr-2">
        <p className="font-semibold">Разговори</p>
        {onClose ? (
          <button type="button" onClick={onClose} className="btn-icon text-slate-300 hover:bg-white/5" aria-label="Скрий разговорите">
            <Icon name="close" />
          </button>
        ) : null}
      </div>
      <div className="space-y-2 px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNew();
            onChosen();
          }}
          className={onClose ? "btn-primary w-full" : "btn-soft w-full"}
        >
          <Icon name="plus" />
          Нов разговор
        </button>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={200}
          aria-label="Търси в разговорите"
          placeholder="Търси в разговорите"
          className="field"
        />
        <ErrorNote message={search.error} onRetry={search.retry} />
        <ErrorNote message={error} onRetry={() => void loadSessions(agent.id).catch(() => undefined)} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {!items ? error ? null : <Loading /> : null}
        {items && !items.length ? (
          <div className="px-1">
            <Empty title="Още няма разговори">Напиши нещо и разговорът ще се запази тук.</Empty>
          </div>
        ) : null}
        {search.searching ? (
          <p className="hint px-3 pb-2">
            <Spinner label="Търся в разговорите…" />
          </p>
        ) : null}
        {items?.length && !shown.length && !search.searching && !search.error ? (
          <div className="px-1">
            <Empty title="Няма разговор с тези думи">Опитай с друга дума от разговора.</Empty>
          </div>
        ) : null}
        <ul className="space-y-1">
          {shown.map((item) => (
            <Row
              key={item.id}
              session={item}
              snippet={asked ? snippets.get(item.id) : undefined}
              open={item.id === chat.sessionId}
              busy={item.id === chat.sessionId && chat.busy}
              onOpen={() => {
                void openConversation(agent.id, item.id);
                onChosen();
              }}
              onRename={() => setRenaming(item)}
              onDelete={() => setRemoving(item)}
            />
          ))}
        </ul>
        {items && !asked && items.length >= SESSION_LIMIT ? (
          <p className="hint px-3 py-3">Показани са последните {SESSION_LIMIT} разговора.</p>
        ) : null}
      </div>
      {renaming ? <Rename agentId={agent.id} session={renaming} onClose={() => setRenaming(null)} /> : null}
      {removing ? (
        <Confirm
          title="Да изтрия ли разговора?"
          confirmLabel="Изтрий разговора"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await removeConversation(agent.id, removing.id);
            setRemoving(null);
          }}
        >
          <p className="prose-text">
            „{sessionTitle(removing.title)}“
            {removing.messages ? ` (${count(removing.messages, "съобщение", "съобщения")})` : ""} ще бъде изтрит завинаги. Наученото и
            спомените остават.
          </p>
        </Confirm>
      ) : null}
    </div>
  );
}

export function ConversationPanel({ agent, onChosen, onNew }: Omit<ListProps, "onClose">) {
  return (
    <aside aria-label="Разговори" className="w-72 shrink-0 border-r border-white/10">
      <ConversationList agent={agent} onChosen={onChosen} onNew={onNew} />
    </aside>
  );
}

export function ConversationSheet({ onClose, onChosen, ...list }: ListProps & { onClose: () => void }) {
  return (
    <Modal title="Разговори" variant="sheet" onClose={onClose}>
      <ConversationList
        {...list}
        onClose={onClose}
        onChosen={() => {
          onChosen();
          onClose();
        }}
      />
    </Modal>
  );
}
