#!/usr/bin/env node
/**
 * Check the n8n workflow exports in n8n/workflows for secrets and identifying data
 * (docs/PLAN.md D3).
 *
 *   node scripts/check-n8n-exports.mjs            checks n8n/workflows
 *   node scripts/check-n8n-exports.mjs <dir>      checks another directory (used by tests)
 *
 * Exits with 1 and lists every problem found, or 0 when all files are clean.
 * Self-contained so it runs on plain Node.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, exit, stdout } from "node:process";
import { pathToFileURL } from "node:url";

export const PLACEHOLDER_CONVEX_URL = "https://your-deployment.convex.site";
export const CREDENTIAL_NAMES = ["LendLoop Convex→n8n HMAC", "LendLoop n8n→Convex HMAC"];
export const EXPECTED_FILES = ["error-handler.json", "overdue-reminders.json", "request-notification.json"];

/** Top-level keys a scrubbed export may have. */
const TOP_LEVEL_KEYS = new Set(["name", "nodes", "connections", "settings"]);
/** Keys that identify an instance, a workflow version, a webhook or stored run data. */
const FORBIDDEN_KEYS = new Set([
  "id",
  "versionId",
  "webhookId",
  "staticData",
  "pinData",
  "meta",
  "shared",
  "tags",
  "active",
  "createdAt",
  "updatedAt",
  "triggerCount",
  "activeVersionId",
]);

const TEXT_PATTERNS = [
  { re: /\bsk_(live|test)_[A-Za-z0-9]+/i, why: "looks like a Clerk secret key" },
  { re: /\bpk_(live|test)_[A-Za-z0-9]+/i, why: "looks like a Clerk publishable key" },
  { re: /\bwhsec_[A-Za-z0-9+/=]+/i, why: "looks like a webhook signing secret" },
  { re: /\b(ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}/, why: "looks like a GitHub token" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}/, why: "looks like a GitHub token" },
  { re: /\bAKIA[0-9A-Z]{16}\b/, why: "looks like an AWS access key" },
  { re: /\bxox[abprs]-[A-Za-z0-9-]+/i, why: "looks like a Slack token" },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: "contains a private key" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/, why: "looks like a JWT" },
  { re: /\b[0-9a-f]{40,}\b/i, why: "long hex string, which could be a secret" },
  {
    re: /\b[A-Z0-9_]*(SECRET|TOKEN|PASSWORD|API_?KEY)[A-Z0-9_]*\s*[:=]\s*["']?[^\s"'<$]{6,}/i,
    why: "assigns a value to a secret-like name",
  },
  { re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, why: "contains an email address" },
  { re: /\bn8n\.cloud\b/i, why: "contains an n8n Cloud instance host" },
  { re: /\$env\b/, why: "reads n8n environment variables" },
  {
    // Basic or Bearer followed by a credential value. The bare words "base64" or header names do not match.
    re: /\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/i,
    why: "looks like a Basic or Bearer authorization header",
  },
];

/**
 * Long base64-looking tokens (32+ characters) that mix upper case, lower case and digits,
 * which is typical of encoded secrets or keys. Plain identifiers, paths and words such as
 * "base64" do not mix all three, and hex strings are reported by the hex pattern above.
 */
const BASE64_RE = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{32,}={0,2}(?![A-Za-z0-9+/=_-])/g;

function findBase64Secrets(text) {
  const found = [];
  for (const m of text.matchAll(BASE64_RE)) {
    const t = m[0];
    if (/[a-z]/.test(t) && /[A-Z]/.test(t) && /[0-9]/.test(t) && !/^[0-9a-f]+$/i.test(t)) found.push(t);
  }
  return found;
}

const URL_RE = /\b(?:https?|wss?):\/\/[^\s"'`\\<>]+/gi;

function isPlaceholderUrl(url) {
  const trimmed = url.replace(/[).,;]+$/, "");
  return trimmed === PLACEHOLDER_CONVEX_URL;
}

/** Walk every value and report forbidden keys and credential problems. */
function walk(value, path, problems) {
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, path + "[" + i + "]", problems));
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    const here = path + "." + key;
    // Condition and assignment ids inside node parameters are labels created by the
    // editor, not instance ids. Every other "id" is rejected.
    const isParameterLabel = key === "id" && /\.parameters\./.test(here);
    if (FORBIDDEN_KEYS.has(key) && !isParameterLabel) {
      problems.push(here + ": forbidden key \"" + key + "\"");
    }
    if (key === "credentials") {
      checkCredentials(child, here, problems);
    }
    walk(child, here, problems);
  }
}

function checkCredentials(creds, path, problems) {
  if (creds === null || typeof creds !== "object" || Array.isArray(creds)) {
    problems.push(path + ": credentials must be an object");
    return;
  }
  for (const [type, ref] of Object.entries(creds)) {
    if (ref === null || typeof ref !== "object") {
      problems.push(path + "." + type + ": credential reference must be an object");
      continue;
    }
    const keys = Object.keys(ref);
    if (keys.some((k) => k !== "name")) {
      problems.push(path + "." + type + ": credential must be referenced by name only (found " + keys.join(", ") + ")");
    }
    if (!CREDENTIAL_NAMES.includes(ref.name)) {
      problems.push(path + "." + type + ": unexpected credential name " + JSON.stringify(ref.name));
    }
  }
}

/**
 * Crypto nodes must be version 2, which reads the HMAC secret from a Crypto credential
 * ("Hmac Secret"). Version 1 keeps the secret as a plain node field, so it is rejected.
 * Credential references must use the "crypto" key and a name only.
 */
const CRYPTO_SECRET_FIELDS = ["secret", "hmacSecret", "privateKey"];

function checkCryptoNodes(data, problems) {
  if (!Array.isArray(data.nodes)) return;
  data.nodes.forEach((node, i) => {
    if (node === null || typeof node !== "object" || node.type !== "n8n-nodes-base.crypto") return;
    const where = "$.nodes[" + i + "] (" + node.name + ")";
    if (typeof node.typeVersion !== "number" || node.typeVersion < 2) {
      problems.push(where + ": Crypto node must be typeVersion 2 or later, which uses credentials");
    }
    const params = node.parameters && typeof node.parameters === "object" ? node.parameters : {};
    for (const field of CRYPTO_SECRET_FIELDS) {
      if (field in params) problems.push(where + ": inline secret field \"" + field + "\" in parameters");
    }
    const creds = node.credentials;
    if (creds === null || typeof creds !== "object" || !("crypto" in creds)) {
      problems.push(where + ": Crypto node must reference a Crypto credential");
      return;
    }
    for (const key of Object.keys(creds)) {
      if (key !== "crypto") problems.push(where + ": unexpected credential type \"" + key + "\"");
    }
    const ref = creds.crypto;
    if (ref === null || typeof ref !== "object" || typeof ref.name !== "string" || ref.name === "") {
      problems.push(where + ": Crypto credential reference must have a name");
    }
  });
}

/** Check one export's text. Returns a list of problems (empty when clean). */
export function checkExportText(text) {
  const problems = [];
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return ["invalid JSON: " + (err instanceof Error ? err.message : String(err))];
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return ["top level must be an object"];
  }
  for (const key of Object.keys(data)) {
    if (!TOP_LEVEL_KEYS.has(key)) problems.push("$." + key + ": unexpected top-level key");
  }
  for (const key of ["name", "nodes", "connections"]) {
    if (!(key in data)) problems.push("$." + key + ": missing");
  }
  if (!Array.isArray(data.nodes)) problems.push("$.nodes: must be an array");
  walk(data, "$", problems);
  checkCryptoNodes(data, problems);
  if (data.settings && data.settings.errorWorkflow !== undefined) {
    problems.push("$.settings.errorWorkflow: instance-specific error workflow reference");
  }

  for (const match of text.matchAll(URL_RE)) {
    if (!isPlaceholderUrl(match[0])) problems.push("URL other than the placeholder: " + match[0]);
  }
  for (const { re, why } of TEXT_PATTERNS) {
    const m = text.match(re);
    if (m) problems.push(why + ": " + m[0].slice(0, 60));
  }
  for (const t of findBase64Secrets(text)) {
    problems.push("long base64-like string, which could be a secret: " + t.slice(0, 60));
  }
  return problems;
}

/**
 * Check every .json file in a directory. With requireExpected, also fail when one of
 * EXPECTED_FILES is missing (used for the default n8n/workflows directory).
 */
export function checkDirectory(dir, { requireExpected = false } = {}) {
  const results = [];
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return { ok: false, results: [{ file: dir, problems: ["directory not found"] }] };
  }
  if (files.length === 0) results.push({ file: dir, problems: ["no .json files found"] });
  if (requireExpected) {
    const missing = EXPECTED_FILES.filter((f) => !files.includes(f));
    if (missing.length > 0) results.push({ file: dir, problems: missing.map((f) => "missing expected file " + f) });
  }
  for (const file of files) {
    const full = join(dir, file);
    if (!statSync(full).isFile()) continue;
    results.push({ file, problems: checkExportText(readFileSync(full, "utf8")) });
  }
  return { ok: results.every((r) => r.problems.length === 0), results };
}

function main() {
  const custom = argv[2] !== undefined;
  const dir = custom ? argv[2] : join(cwd(), "n8n", "workflows");
  const { ok, results } = checkDirectory(dir, { requireExpected: !custom });
  for (const { file, problems } of results) {
    if (problems.length === 0) {
      stdout.write("ok    " + file + "\n");
    } else {
      stdout.write("FAIL  " + file + "\n");
      for (const p of problems) stdout.write("      - " + p + "\n");
    }
  }
  stdout.write(ok ? "n8n exports are clean.\n" : "n8n export check failed.\n");
  exit(ok ? 0 : 1);
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) main();
