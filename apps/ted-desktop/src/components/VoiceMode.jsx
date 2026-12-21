import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import { ted } from "../bridge.js";
import { startRecorder } from "../lib/voice.js";
import { plainText } from "../lib/format.js";
import avatar from "../assets/avatar.webp";

// Voice conversation: try WebRTC realtime first; keep turn-based STT → chat → TTS as fallback.
// ask(question, done) sends the text; speak(text) resolves when the reading ends.
export default function VoiceMode({ close, toast, ask, speak, stopSpeak }) {
  const [st, setSt] = useState("idle");
  const [mode, setMode] = useState("fallback");
  const [heard, setHeard] = useState("");
  const [answer, setAnswer] = useState("");
  const [problem, setProblem] = useState("");
  const recRef = useRef(null);
  const alive = useRef(true);
  const rtcRef = useRef(null);
  const sessionRef = useRef("");

  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("keydown", k);
    tryRealtime();
    return () => {
      alive.current = false;
      document.removeEventListener("keydown", k);
      if (recRef.current) recRef.current.cancel();
      stopRealtime();
      stopSpeak();
    };
  }, []);

  function stopRealtime() {
    const rtc = rtcRef.current;
    rtcRef.current = null;
    sessionRef.current = "";
    if (!rtc) return;
    try { rtc.dc && rtc.dc.close(); } catch { /* already closed */ }
    try { rtc.pc && rtc.pc.close(); } catch { /* already closed */ }
    if (rtc.stream) rtc.stream.getTracks().forEach((t) => t.stop());
    if (rtc.audio) { try { rtc.audio.pause(); } catch { /* nothing playing */ } }
  }

  async function bargeIn() {
    const id = sessionRef.current;
    stopSpeak();
    if (rtcRef.current && rtcRef.current.audio) {
      try { rtcRef.current.audio.pause(); } catch { /* ignore */ }
    }
    if (id) {
      try { await ted.cloud.call({ action: "voice_interrupt", session_id: id }); } catch { /* local stop already happened */ }
    }
    if (alive.current) setSt("listening");
  }

  async function tryRealtime() {
    if (!window.RTCPeerConnection || !navigator.mediaDevices) { setMode("fallback"); return; }
    let minted;
    try { minted = await ted.cloud.call({ action: "voice_session" }); } catch { minted = null; }
    if (!alive.current) return;
    if (!minted || !minted.ok || !minted.client_secret || !minted.webrtc_url) {
      setMode("fallback");
      return;
    }
    setSt("starting");
    setMode("realtime");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (!alive.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      const pc = new RTCPeerConnection();
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const audio = new Audio();
      audio.autoplay = true;
      pc.ontrack = (ev) => { audio.srcObject = ev.streams[0]; audio.play().catch(() => {}); };
      const dc = pc.createDataChannel("oai-events");
      dc.onmessage = (ev) => {
        let msg = {};
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === "input_audio_buffer.speech_started") bargeIn();
        if (msg.type === "response.audio_transcript.delta" && msg.delta) setAnswer((a) => (a + msg.delta).slice(-400));
        if (msg.type === "conversation.item.input_audio_transcription.completed" && msg.transcript) setHeard(msg.transcript);
        if (msg.type === "response.function_call_arguments.done") {
          ted.cloud.call({
            action: "voice_tool",
            name: msg.name,
            arguments: (() => { try { return JSON.parse(msg.arguments || "{}"); } catch { return {}; } })()
          }).then((gate) => {
            if (gate && gate.ok === false && gate.error === "approval_required") {
              setProblem("Тед чака вашето одобрение в чата.");
            }
          }).catch(() => {});
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdpRes = await fetch(minted.webrtc_url, {
        method: "POST",
        headers: { Authorization: "Bearer " + minted.client_secret, "Content-Type": "application/sdp" },
        body: offer.sdp
      });
      if (!sdpRes.ok) throw new Error("sdp");
      const answerSdp = await sdpRes.text();
      await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
      rtcRef.current = { pc, dc, stream, audio };
      sessionRef.current = minted.session_id || "";
      if (alive.current) setSt("listening");
    } catch {
      stopRealtime();
      if (alive.current) { setMode("fallback"); setSt("idle"); }
    }
  }

  async function finishRecording() {
    const rec = recRef.current; recRef.current = null;
    if (!rec) return;
    setSt("thinking");
    const out = await rec.stop();
    if (!alive.current) return;
    if (!out.ok) { setProblem(out.error); setSt("idle"); return; }
    let t;
    try { t = await ted.voice.transcribe({ mime: out.mime, data: out.data }); } catch { t = null; }
    if (!alive.current) return;
    if (!t || !t.ok) { setProblem((t && t.error) || "Разпознаването не успя."); setSt("idle"); return; }
    const q = String(t.text || "").trim();
    if (!q) { setProblem("Не чух въпрос – опитайте отново."); setSt("idle"); return; }
    setHeard(q); setAnswer("");
    ask(q, async (a, err) => {
      if (!alive.current) return;
      setAnswer(a || "");
      if (!a) { if (err) setProblem(err); setSt("idle"); return; }
      setSt("speaking");
      const r = await speak(a);
      if (!alive.current) return;
      if (r && !r.ok) toast(r.error);
      setSt((x) => (x === "speaking" ? "idle" : x));
    });
  }

  async function mic() {
    setProblem("");
    if (mode === "realtime" && rtcRef.current) {
      if (st === "speaking" || st === "listening") { await bargeIn(); return; }
      return;
    }
    if (st === "thinking") return;
    if (st === "speaking") { stopSpeak(); setSt("idle"); return; }
    if (st === "listening") { finishRecording(); return; }
    setHeard(""); setAnswer(""); setSt("starting");
    const rec = await startRecorder({ maxMs: 120000, onLimit: () => finishRecording() });
    if (!alive.current) { if (rec.ok) rec.cancel(); return; }
    if (!rec.ok) { setProblem(rec.error); setSt("idle"); return; }
    recRef.current = rec; setSt("listening");
  }

  const label = {
    idle: mode === "realtime" ? "Свързвам гласа на живо…" : "Натиснете микрофона и говорете",
    starting: mode === "realtime" ? "Включвам гласа на живо…" : "Включвам микрофона…",
    listening: mode === "realtime" ? "🎙️ На живо — говорете, можете да прекъснете Тед" : "🎙️ Слушам… натиснете отново, когато сте готови",
    thinking: "💭 Тед работи…",
    speaking: "🔊 Тед говори…"
  }[st];
  const plain = plainText(answer);
  return (
    <div className="voice" role="dialog" aria-label="Гласов режим">
      <div className={"orb " + st}><img src={avatar} alt="" /></div>
      <h2>Гласов режим</h2>
      <p className="vl">{label}</p>
      {heard ? <p className="vq">„{heard}“</p> : null}
      {answer ? <p className="va">{plain.slice(0, 280)}{plain.length > 280 ? "…" : ""}</p> : null}
      {problem ? <p className="vn" role="alert">⚠️ {problem}</p> : null}
      <div className="vb">
        <button className={"micb " + st} aria-label="Микрофон" onClick={mic} disabled={st === "thinking" || (st === "starting" && mode !== "realtime")}>{st === "listening" || st === "starting" ? <Icon n="stopsq" fill="currentColor" /> : <Icon n="mic" />}</button>
        <button className="end" aria-label="Край" onClick={close}><Icon n="x" /></button>
      </div>
      <p className="vn">{mode === "realtime" ? "Гласът е на живо · можете да прекъснете Тед · Esc затваря" : "Записът се изпраща за разпознаване към сървъра на Тед · Esc затваря"}</p>
    </div>
  );
}
