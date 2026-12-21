// Minimal WebSocket control channel (no extra dependency).
"use strict";

const crypto = require("crypto");

function acceptKey(key) {
  return crypto.createHash("sha1").update(String(key) + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
}

function encode(text) {
  const payload = Buffer.from(String(text));
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  }
  return Buffer.concat([header, payload]);
}

function decode(buf) {
  if (!buf || buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  let len = buf[1] & 0x7f;
  let off = 2;
  if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
  const masked = (buf[1] & 0x80) !== 0;
  let mask = null;
  if (masked) { mask = buf.slice(off, off + 4); off += 4; }
  const data = buf.slice(off, off + len);
  if (masked && mask) {
    for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
  }
  if (opcode === 8) return { close: true };
  return { text: data.toString("utf8") };
}

function handleUpgrade(req, socket, onMessage) {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + acceptKey(key) + "\r\n\r\n"
  );
  socket.on("data", async (buf) => {
    const msg = decode(buf);
    if (!msg) return;
    if (msg.close) { socket.end(); return; }
    let body = {};
    try { body = JSON.parse(msg.text || "{}"); } catch (e) { body = { error: "invalid_json" }; }
    const reply = await onMessage(body, msg.text || "");
    socket.write(encode(JSON.stringify(reply || { ok: true })));
  });
}

module.exports = { handleUpgrade, encode, decode, acceptKey };
