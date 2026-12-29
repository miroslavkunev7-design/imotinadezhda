"use strict";
const questions = require("../mobile/ted-check.json");
const expected = {chat:43, context:51, dot:17};

// The check is opt-in. Accept only the three preset questions and a short,
// non-secret correlation label. Do not copy any account or project fields.
function prepare(body) {
  const {step, run} = body.chat_check || {};
  if (typeof run !== "string" || !/^[a-f0-9]{12}$/.test(run) ||
      typeof step !== "string" || !Object.hasOwn(questions,step)) return null;
  const rows = body.messages;
  if (!Array.isArray(rows) || rows.length !== (step === "context" ? 3 : 1) ||
      rows.at(-1)?.text !== questions[step] || rows.at(-1)?.role !== "user") return null;
  const messages = [];
  if (step === "context") {
    if (rows[0]?.text !== questions.chat || rows[1]?.role !== "assistant" || !correct(rows[1]?.text, "chat")) return null;
    messages.push({role:"user", text:questions.chat},{role:"assistant", text:rows[1].text.trim()});
  }
  messages.push({role:"user",text:questions[step]});
  const input = {action:"", model:"onyx-7.3",effort:"light",messages};
  if (step === "dot") {
    if (!body.dot_id) return null;
    input.dot_id = body.dot_id;
    input.dot_name = String(body.dot_name || "DOT").slice(0,80);
    input.dot_description = String(body.dot_description || "").slice(0,1800);
  }
  return {input, check:{run,step}};
}
function correct(text,step) {
  if (typeof text !== "string" || text.length>48) return false;
  const number=text.trim().match(/^(\*\*|)([0-9]+)(?:[.,]0+)?\1\.?$/);
  return !!number && number[2]===String(expected[step]);
}
function report(check, response) {
  if (!check) return;
  const {run,step}=check;
  let outcome = "error";
  if (response?.ok && response.status==="done") outcome = correct(response.text,step) ? "pass" : "unexpected";
  else if (response?.ok && response.status==="queued") outcome = "started";
  else if (response?.ok && response.status==="running") return;
  const storage = response?.historyUnavailable ? " storage_unavailable" : "";
  console.log("nd_chat_check_v1 " + run + " " + step + " " + outcome + storage);
}
module.exports={prepare,report,correct};
