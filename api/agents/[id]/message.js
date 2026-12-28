"use strict";
const { handleAgents } = require("../../_agents-http.js");
module.exports = async (req, res) => {
  req.query = Object.assign({}, req.query || {}, { op: "message" });
  return handleAgents(req, res);
};
