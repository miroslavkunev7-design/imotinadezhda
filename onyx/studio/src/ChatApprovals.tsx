import { useState } from "react";
import { Approval, askedFor, decideApproval, Outcome, useApprovals } from "./approvals";
import { openConversation, refreshChat } from "./chat";
import { count, describeParam, HIDDEN_PARAMS, toolLabel } from "./format";
import { ErrorNote, Spinner, useAction } from "./ui";

const SHOWN = 2;

export function ApprovalFacts({ item }: { item: Approval }) {
  const facts = Object.entries(item.arguments || {}).filter(([key, value]) => !HIDDEN_PARAMS.has(key) && value !== "" && value !== null);
  if (!facts.length) return null;
  return (
    <dl className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg bg-onyx-900 p-2">
      {facts.map(([key, value]) => {
        const { label, text } = describeParam(key, value);
        return (
          <div key={key}>
            <dt className="text-xs text-slate-400">{label}</dt>
            <dd className="prose-text whitespace-pre-wrap">{text}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function Card({ item, agentId, onDecided }: { item: Approval; agentId: string; onDecided: (item: Approval, outcome: Outcome) => void }) {
  const { busy, error, run } = useAction();
  const title = askedFor(item);
  const decide = (decision: "approve" | "deny") =>
    void run(decision, async () => onDecided(item, await decideApproval(agentId, item, decision)));
  return (
    <li className="rounded-xl bg-onyx-950/70 p-3 text-sm">
      <p className="prose-text font-medium">{title}</p>
      {title !== toolLabel(item.tool_name) ? <p className="hint">{toolLabel(item.tool_name)}</p> : null}
      <details>
        <summary className="inline-flex min-h-11 items-center text-slate-300 underline underline-offset-2">Какво точно ще направя</summary>
        <ApprovalFacts item={item} />
      </details>
      <ErrorNote message={error} className="mt-2" />
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => decide("approve")} className="btn-primary">
          {busy === "approve" ? <Spinner /> : null}
          {busy === "approve" ? "Изпълнявам…" : "Одобри"}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => decide("deny")} className="btn-soft">
          {busy === "deny" ? <Spinner /> : null}
          Откажи
        </button>
      </div>
    </li>
  );
}

/** What waits for a word from the person, right above the field. After it the agent goes on by itself. */
export default function ChatApprovals({ agentId, sessionId, onOpenAll }: { agentId: string; sessionId: string | null; onOpenAll: () => void }) {
  const { items } = useApprovals(agentId);
  const [told, setTold] = useState<(Outcome & { elsewhere: string }) | null>(null);
  const decided = (item: Approval, outcome: Outcome) => {
    const place = item.conversation_id || "";
    const elsewhere = outcome.continues && place && place !== sessionId ? place : "";
    // In the open conversation the next answer says what came of it; only a failure is told here too.
    setTold(outcome.continues && !elsewhere && outcome.good ? null : { ...outcome, elsewhere });
    refreshChat(agentId);
  };
  if (!items.length && !told) return null;
  return (
    <div className="space-y-2">
      {told && !told.good ? <ErrorNote message={told.text} onClose={() => setTold(null)} /> : null}
      {told?.good ? (
        <p role="status" className="flex flex-wrap items-center gap-x-3 text-sm text-emerald-300">
          {told.text}
          {told.elsewhere ? (
            <button
              type="button"
              onClick={() => {
                setTold(null);
                void openConversation(agentId, told.elsewhere);
              }}
              className="btn-quiet text-[#c5d1ff]"
            >
              Отвори разговора, в който продължавам
            </button>
          ) : null}
        </p>
      ) : null}
      {items.length ? (
        <section aria-label="Чака твоето одобрение" className="max-h-[45vh] overflow-y-auto rounded-2xl border border-amber-300/30 bg-amber-400/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-amber-100">
              {items.length === 1 ? "Чака твоето одобрение" : `${count(items.length, "действие чака", "действия чакат")} твоето одобрение`}
            </h3>
            {items.length > SHOWN ? (
              <button type="button" onClick={onOpenAll} className="btn-quiet text-amber-100">
                Виж всички
              </button>
            ) : null}
          </div>
          <ul className="mt-2 space-y-2">
            {items.slice(0, SHOWN).map((item) => (
              <Card key={item.id} item={item} agentId={agentId} onDecided={decided} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
