import React, { useEffect, useState } from "react";

async function api(action, body) {
  const token = (() => {
    try {
      const raw = localStorage.getItem("ted-web:secure:session");
      const sess = raw ? JSON.parse(raw) : null;
      return (sess && (sess.access_token || sess.accessToken)) || "";
    } catch (e) { return ""; }
  })();
  const r = await fetch("/api/tools?action=" + encodeURIComponent(action), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token ? "Bearer " + token : "" },
    body: JSON.stringify(body || {})
  });
  return r.json().catch(() => ({ ok: false }));
}

export function GroupRoom() {
  const [teammates, setTeammates] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState("");
  const [messages, setMessages] = useState([]);
  const [queued, setQueued] = useState(0);
  const [priority, setPriority] = useState(true);
  const [text, setText] = useState("");
  const [name, setName] = useState("Дот");
  async function refresh() {
    const t = await api("teammate_list", {});
    if (t && t.ok) setTeammates(t.teammates || []);
    const r = await api("room_list", {});
    if (r && r.ok) {
      setRooms(r.rooms || []);
      if (!roomId && r.rooms && r.rooms[0]) setRoomId(r.rooms[0].id);
    }
    if (roomId) {
      const m = await api("room_messages", { roomId });
      if (m && m.ok) { setMessages(m.messages || []); setQueued(m.queued || 0); }
    }
  }
  useEffect(() => { refresh(); }, [roomId]);
  async function addMate() {
    await api("teammate_upsert", { bot_name: name, role: "reviewer", persona: "кратък преглед", wake_policy: "priority" });
    await refresh();
  }
  async function addRoom() {
    await api("room_create", { name: "Екип", members: teammates.map((t) => t.id) });
    await refresh();
  }
  async function send() {
    if (!roomId || !text.trim()) return;
    await api("room_message", { roomId, body: text, priority });
    setText("");
    await refresh();
  }
  async function drain() {
    const target = teammates[0];
    if (!target) return;
    await api("room_drain", { teammateId: target.id });
    await refresh();
  }
  return (
    <div className="sheet" data-testid="group-room">
      <div className="sec-h">Стая на екипа</div>
      <p>Приоритетните съобщения събуждат веднага. Неприоритетните чакат следващия ход.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={name} onChange={(e) => setName(e.target.value)} data-testid="teammate-name" />
        <button className="b" onClick={addMate} data-testid="teammate-add">Добави колега</button>
        <button className="b" onClick={addRoom} data-testid="room-create">Нова стая</button>
      </div>
      <ul data-testid="teammate-list">
        {teammates.map((t) => <li key={t.id}>{t.bot_name} · {t.role} · {t.wake_policy} · {t.status}</li>)}
      </ul>
      <select value={roomId} onChange={(e) => setRoomId(e.target.value)} data-testid="room-select">
        <option value="">стая</option>
        {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {queued ? <span data-testid="queued-badge">На опашка: {queued}</span> : <span data-testid="queued-badge">На опашка: 0</span>}
      <ul data-testid="room-messages">
        {messages.map((m) => (
          <li key={m.id} data-priority={m.priority ? "1" : "0"} data-queued={m.queued ? "1" : "0"}>
            {m.priority ? "priority" : "queued"} · {(m.body && m.body.text) || ""}
          </li>
        ))}
      </ul>
      <label><input type="checkbox" checked={priority} onChange={(e) => setPriority(e.target.checked)} data-testid="priority-toggle" /> Приоритет</label>
      <textarea value={text} onChange={(e) => setText(e.target.value)} data-testid="room-text" />
      <button className="b" onClick={send} data-testid="room-send">Изпрати</button>
      <button className="b" onClick={drain} data-testid="room-drain">Следващ ход</button>
    </div>
  );
}

export default GroupRoom;
