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
];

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
  return problems;
}

/** Check every .json file in a directory. */
export function checkDirectory(dir) {
  const results = [];
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return { ok: false, results: [{ file: dir, problems: ["directory not found"] }] };
  }
  if (files.length === 0) results.push({ file: dir, problems: ["no .json files found"] });
  for (const file of files) {
    const full = join(dir, file);
    if (!statSync(full).isFile()) continue;
    results.push({ file, problems: checkExportText(readFileSync(full, "utf8")) });
  }
  return { ok: results.every((r) => r.problems.length === 0), results };
}

function main() {
  const dir = argv[2] ?? join(cwd(), "n8n", "workflows");
  const { ok, results } = checkDirectory(dir);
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
