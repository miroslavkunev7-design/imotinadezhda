import React from "react";

const TITLES = {
  shopping: "Пазаруване",
  flights: "Полети",
  hotels: "Хотели",
  cars: "Коли под наем",
  restaurants: "Ресторанти",
  places: "Места",
  events: "Събития",
  tickets: "Билети",
  cart: "Количка",
  order: "Поръчка",
  question: "Въпрос",
  form: "Формуляр",
  compare: "Сравнение",
  chart: "Графика",
  approval: "Одобрение"
};

function Options({ options, selected, onSelect }) {
  return (
    <ul className="rich-opts">
      {(options || []).map((o) => (
        <li key={o.id} data-selected={selected === o.id ? "1" : "0"}>
          <b>{o.title}</b>
          {o.merchant ? <small> · {o.merchant}</small> : null}
          {o.price != null ? <span> {o.price} {o.currency || "EUR"}</span> : null}
          {onSelect ? <button type="button" onClick={() => onSelect(o.id)}>Избери</button> : null}
        </li>
      ))}
    </ul>
  );
}

export function RichCard({ card, onSelect, onBuy, onSubmit }) {
  if (!card) return null;
  const view = card.view || card.payload || card;
  const kind = view.kind || view.type || card.kind;
  return (
    <div className={"card rich-card rich-" + kind} data-testid={"rich-card-" + kind} data-kind={kind}>
      <h4>{TITLES[kind] || view.title || kind}</h4>
      {view.query ? <p className="note">{view.query}</p> : null}
      {kind === "compare" ? (
        <table data-testid="compare-table">
          <thead><tr>{(view.columns || []).map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{(view.rows || []).map((r, i) => <tr key={i}>{(view.columns || Object.keys(r)).map((c) => <td key={c}>{String(r[c] == null ? "" : r[c])}</td>)}</tr>)}</tbody>
        </table>
      ) : null}
      {kind === "chart" ? (
        <div data-testid="chart-card">{(view.series || []).map((s, i) => <div key={i}>{s.label || s.name}: {String(s.value)}</div>)}</div>
      ) : null}
      {kind === "form" || kind === "question" ? (
        <form onSubmit={(e) => { e.preventDefault(); onSubmit && onSubmit(Object.fromEntries(new FormData(e.target))); }}>
          {(view.fields || []).map((f) => <label key={f.name}>{f.label || f.name}<input name={f.name} /></label>)}
          <button type="submit">Изпрати</button>
        </form>
      ) : null}
      {kind === "approval" || view.approval ? (
        <div data-testid="approval-card">Покупката изисква изрично одобрение.</div>
      ) : null}
      {view.options ? <Options options={view.options} selected={view.selected_id || card.selected_id} onSelect={onSelect} /> : null}
      {onBuy && (kind === "flights" || kind === "shopping" || kind === "hotels" || kind === "cars" || kind === "tickets" || kind === "cart" || kind === "order") ? (
        <button type="button" data-testid="card-buy" onClick={() => onBuy(card)}>Купи / резервирай</button>
      ) : null}
    </div>
  );
}

export default RichCard;
