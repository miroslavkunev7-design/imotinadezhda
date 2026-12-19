// Stage 09 facade: orchestrator, coding runner, teammates.
"use strict";

const SUB = require("../../apps/worker/workflows/subagent.js");
const CODING = require("../coding/runner.js");
const TEAM = require("../teammates/router.js");
const STORE = require("./store.js");
const V = require("./validate.js");

function resetAll() {
  SUB.resetOrchestrator();
  CODING.resetRunner();
  TEAM.resetRouter();
}

module.exports = { SUB, CODING, TEAM, STORE, V, resetAll };
