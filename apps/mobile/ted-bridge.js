// Native companion bridge contract for Ted mobile. The PWA at /mobile/ted/ calls the same actions.
"use strict";

const CONTRACT = require("./bridge-contract.json");

function capabilities() {
  return CONTRACT.capabilities.slice();
}

function actionUrl(name) {
  return CONTRACT.transport[name] || "";
}

module.exports = { CONTRACT, capabilities, actionUrl };
