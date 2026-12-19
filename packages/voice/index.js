// Stage 12 unified Voice Gateway: realtime, phone, meetings, memos.
"use strict";

const REALTIME = require("./realtime.js");
const PHONE = require("./phone.js");
const MEETINGS = require("./meetings.js");
const MEMOS = require("./memos.js");
const STORE = require("./store.js");

function resetVoice() {
  STORE.resetStore();
}

function setFetch(fn) {
  REALTIME.setFetch(fn);
  PHONE.setFetch(fn);
  MEETINGS.setFetch(fn);
  MEMOS.setFetch(fn);
}

module.exports = {
  REALTIME, PHONE, MEETINGS, MEMOS, STORE,
  resetVoice, setFetch,
  mintSession: REALTIME.mintSession,
  interrupt: REALTIME.interrupt,
  handleToolCall: REALTIME.handleToolCall,
  placeCall: PHONE.placeCall,
  joinMeeting: MEETINGS.joinMeeting,
  leaveMeeting: MEETINGS.leaveMeeting,
  saveMemo: MEMOS.saveMemo
};
