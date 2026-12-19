// Strict JSON Schema subset used by the MCP Tool Gateway before execute.
"use strict";

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function matchesType(expected, value) {
  const t = typeOf(value);
  if (expected === "integer") return t === "number" && Number.isInteger(value);
  if (expected === "number") return t === "number" && Number.isFinite(value);
  return t === expected;
}

function validate(schema, value, path) {
  const issues = [];
  const at = path || "";
  if (!schema || typeof schema !== "object") return issues;
  if (schema.enum && schema.enum.indexOf(value) === -1) {
    issues.push({ path: at, message: "enum" });
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(t, value))) {
      issues.push({ path: at, message: "type " + types.join("|") });
      return issues;
    }
  }
  if (typeof value === "string") {
    if (schema.minLength != null && value.length < schema.minLength) issues.push({ path: at, message: "minLength" });
    if (schema.maxLength != null && value.length > schema.maxLength) issues.push({ path: at, message: "maxLength" });
    if (schema.pattern) {
      try { if (!new RegExp(schema.pattern).test(value)) issues.push({ path: at, message: "pattern" }); }
      catch (e) { issues.push({ path: at, message: "pattern" }); }
    }
  }
  if (typeof value === "number") {
    if (schema.minimum != null && value < schema.minimum) issues.push({ path: at, message: "minimum" });
    if (schema.maximum != null && value > schema.maximum) issues.push({ path: at, message: "maximum" });
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) issues.push({ path: at, message: "minItems" });
    if (schema.maxItems != null && value.length > schema.maxItems) issues.push({ path: at, message: "maxItems" });
    if (schema.items) value.forEach((item, i) => issues.push.apply(issues, validate(schema.items, item, at + "[" + i + "]")));
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const props = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
    const required = Array.isArray(schema.required) ? schema.required : [];
    required.forEach((k) => {
      if (value[k] === undefined) issues.push({ path: at ? at + "." + k : k, message: "required" });
    });
    Object.keys(value).forEach((k) => {
      if (props[k]) issues.push.apply(issues, validate(props[k], value[k], at ? at + "." + k : k));
      else if (schema.additionalProperties === false) issues.push({ path: at ? at + "." + k : k, message: "additionalProperties" });
    });
  }
  return issues;
}

function validateArgs(schema, args) {
  const input = args == null ? {} : args;
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, issues: [{ path: "", message: "object" }] };
  }
  const spec = schema && typeof schema === "object" ? schema : { type: "object" };
  const issues = validate(spec, input, "");
  return issues.length ? { ok: false, issues } : { ok: true, data: input };
}

module.exports = { validateArgs, validate };
