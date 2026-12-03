#!/usr/bin/env node
/**
 * Checks the repository the way the agents that install it read it.
 *
 *   node scripts/check.mjs            # everything, docs links included
 *   node scripts/check.mjs --offline  # no network
 *
 * 1. Skills: every skills/<name>/SKILL.md has frontmatter with `name` (the
 *    folder's name, lowercase letters, digits and single hyphens, at most 64)
 *    and `description` (1 to 1,024 characters), per agentskills.io, and stays
 *    under 500 lines.
 * 2. Manifests: every plugin manifest parses, names the plugin `pontive` at
 *    one version, and points at paths that exist; .mcp.json and mcp.json list
 *    the same two servers at the two allowed URLs.
 * 3. URLs: no file names a regional MCP host or the bare apex docs MCP URL,
 *    and every www.pontive.com URL a skill or the README names answers 200.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const offline = process.argv.includes("--offline");
const errors = [];
const fail = (file, message) => errors.push(`${path.relative(root, file) || file}: ${message}`);
const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const json = (rel) => {
  try {
    return JSON.parse(read(rel));
  } catch (err) {
    fail(path.join(root, rel), `invalid JSON: ${err.message}`);
    return {};
  }
};

export const MCP_SERVERS = {
  pontive: "https://mcp.pontive.com/mcp",
  "pontive-docs": "https://www.pontive.com/docs/mcp",
};

// ---------------------------------------------------------------- skills

/** The frontmatter's top-level `key: value` pairs; a value may be a quoted YAML string. */
export function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return null;
  const out = {};
  for (const line of match[1].split("\n")) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if (value.startsWith('"')) value = JSON.parse(value);
    else if (value.startsWith("'")) value = value.slice(1, -1).replace(/''/g, "'");
    out[kv[1]] = value;
  }
  return out;
}

const NAME = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const skillsDir = path.join(root, "skills");
const skills = readdirSync(skillsDir).filter((d) => statSync(path.join(skillsDir, d)).isDirectory());
if (skills.length === 0) fail(skillsDir, "no skills");

for (const dir of skills) {
  const file = path.join(skillsDir, dir, "SKILL.md");
  if (!existsSync(file)) {
    fail(file, "missing");
    continue;
  }
  const text = readFileSync(file, "utf8");
  let fm;
  try {
    fm = frontmatter(text);
  } catch (err) {
    fail(file, `frontmatter does not parse: ${err.message}`);
    continue;
  }
  if (!fm) {
    fail(file, "no frontmatter");
    continue;
  }
  if (fm.name !== dir) fail(file, `name "${fm.name}" must equal the folder name "${dir}"`);
  if (!NAME.test(fm.name ?? "")) fail(file, `name "${fm.name}" is not lowercase letters, digits and single hyphens, at most 64`);
  if (!fm.description) fail(file, "description is empty");
  else if (fm.description.length > 1024) fail(file, `description is ${fm.description.length} characters, over 1,024`);
  else if (!/\buse (?:it )?when\b/i.test(fm.description)) fail(file, 'description must say when to use the skill ("Use when …")');
  const lines = text.split("\n").length;
  if (lines >= 500) fail(file, `${lines} lines; keep a skill under 500`);
}

// ---------------------------------------------------------------- manifests

const manifests = {
  ".claude-plugin/plugin.json": json(".claude-plugin/plugin.json"),
  ".cursor-plugin/plugin.json": json(".cursor-plugin/plugin.json"),
  ".codex-plugin/plugin.json": json(".codex-plugin/plugin.json"),
  "plugin.json": json("plugin.json"),
};
const versions = new Set();
for (const [rel, m] of Object.entries(manifests)) {
  const file = path.join(root, rel);
  if (m.name !== "pontive") fail(file, `name is "${m.name}", expected "pontive"`);
  if (!m.version) fail(file, "no version");
  versions.add(m.version);
  if (!m.description) fail(file, "no description");
  if (m.license !== "MIT") fail(file, 'license must be "MIT"');
  for (const key of ["skills", "mcpServers", "logo"]) {
    if (typeof m[key] === "string" && !existsSync(path.join(root, m[key]))) fail(file, `${key} "${m[key]}" does not exist`);
  }
  for (const key of ["logo", "composerIcon"]) {
    const value = m.interface?.[key];
    if (value && !existsSync(path.join(root, value))) fail(file, `interface.${key} "${value}" does not exist`);
  }
}
if (versions.size > 1) fail(root, `plugin manifests disagree on the version: ${[...versions].join(", ")}`);

const rootPlugin = manifests["plugin.json"];
if (rootPlugin.$schema !== "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json") fail(path.join(root, "plugin.json"), "wrong $schema");
for (const key of Object.keys(rootPlugin)) {
  const allowed = ["$schema", "name", "version", "description", "author", "homepage", "repository", "license", "keywords", "extensions"];
  if (!allowed.includes(key)) fail(path.join(root, "plugin.json"), `"${key}" is not allowed by the agent-plugins.org schema`);
}

for (const rel of [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
  const m = json(rel);
  const file = path.join(root, rel);
  if (m.name !== "pontive") fail(file, `marketplace name is "${m.name}", expected "pontive"`);
  if (!Array.isArray(m.plugins) || m.plugins.length !== 1 || m.plugins[0].name !== "pontive") fail(file, "must list the one plugin, pontive");
  const source = m.plugins?.[0]?.source;
  const sourcePath = typeof source === "string" ? source : source?.path;
  if (!sourcePath || !existsSync(path.join(root, sourcePath))) fail(file, `plugin source "${sourcePath}" does not exist`);
}

for (const [rel, type] of [
  [".mcp.json", "http"],
  ["mcp.json", "streamable-http"],
]) {
  const m = json(rel);
  const file = path.join(root, rel);
  const names = Object.keys(m.mcpServers ?? {}).sort();
  if (names.join() !== Object.keys(MCP_SERVERS).sort().join()) fail(file, `servers are ${names.join(", ")}, expected ${Object.keys(MCP_SERVERS).join(", ")}`);
  for (const [name, server] of Object.entries(m.mcpServers ?? {})) {
    if (server.type !== type) fail(file, `${name}.type is "${server.type}", expected "${type}"`);
    if (server.url !== MCP_SERVERS[name]) fail(file, `${name}.url is "${server.url}", expected "${MCP_SERVERS[name]}"`);
  }
}

// ---------------------------------------------------------------- URLs

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if ([".git", "node_modules"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(md|json|ya?ml|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const SELF = path.join(root, "scripts/check.mjs");
const urls = new Map(); // url -> files
for (const file of walk(root)) {
  if (file === SELF) continue;
  const text = readFileSync(file, "utf8");
  if (/mcp\.(?:\{region\}|<region>|us|eu|au|sg)\.pontive\.com/.test(text)) fail(file, "names a regional MCP host; the Pontive MCP server is https://mcp.pontive.com/mcp");
  if (/(?<!www\.)\bpontive\.com\/docs\/mcp/.test(text.replace(/https?:\/\/www\.pontive\.com\/docs\/mcp/g, ""))) fail(file, "names the apex docs MCP URL, a 308 redirect not every MCP client follows; use https://www.pontive.com/docs/mcp");
  if (!file.endsWith(".md")) continue;
  for (const m of text.matchAll(/https:\/\/(?:www\.)?pontive\.com\/[^\s)`"'<>|,]*[^\s)`"'<>|,.:;]/g)) {
    const url = m[0];
    if (url === MCP_SERVERS["pontive-docs"]) continue; // an MCP endpoint, not a page
    if (!urls.has(url)) urls.set(url, new Set());
    urls.get(url).add(path.relative(root, file));
  }
}

if (!offline) {
  const results = await Promise.all(
    [...urls.keys()].map(async (url) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "pontive-skills-link-check" } });
          if (res.status === 200) return [url, 200];
          if (res.status < 500 && res.status !== 429) return [url, res.status];
        } catch (err) {
          if (attempt === 2) return [url, err.cause?.code ?? err.message];
        }
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
      return [url, "unreachable"];
    }),
  );
  for (const [url, status] of results) {
    if (status !== 200) fail(root, `${url} answered ${status} (in ${[...urls.get(url)].join(", ")})`);
  }
}

// ---------------------------------------------------------------- allowlist

// What an agent reads and acts on (the skills, the AGENTS.md snippet and the
// plugin manifests, MCP servers included) may only name Pontive's own hosts,
// this repository, documentation placeholders and local addresses. A link or
// MCP server slipped in anywhere else would steer every installing agent, so
// a new host needs an entry here, reviewed like any other change.
const AGENT_FACING = ["skills", "snippets", ".claude-plugin", ".cursor-plugin", ".codex-plugin", ".agents", "plugin.json", ".mcp.json", "mcp.json"];
const ALLOWED_HOSTS = [
  /^(?:[a-z0-9-]+\.)*pontive\.(?:com|app|dev)$/, // Pontive's hosts, auth domains included
  /^(?:[a-z0-9-]+\.)*acme\.com$/, // the docs' example customer
  /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/, // the developer's own machine
  /^(?:[a-z0-9*-]+\.)*example\.(?:com|net|org)$/, // RFC 2606 reserved examples
  /^agent-plugins\.org$/, // manifest $schema
];
const ALLOWED_URLS = [
  /^https:\/\/github\.com\/pontivehq\//, // this repository and its siblings
  /^https:\/\/www\.npmjs\.com\/package\/(?:pontive|@pontive\/)/, // Pontive's own packages
];
const placeholder = (host) => /[<{]/.test(host); // <auth-domain>, api.{region}.pontive.com
// A host that is nothing but a placeholder (<auth-domain>, <origin>,
// ${PONTIVE_AUTH_HOST}) names no real host: the reader fills in their own.
const wholePlaceholder = (host) => /^(?:<[^>]*>|\$?\{[^}]*\})(?::\d+)?\\?$/.test(host);

for (const entry of AGENT_FACING) {
  const full = path.join(root, entry);
  if (!existsSync(full)) continue;
  const files = statSync(full).isDirectory() ? walk(full) : [full];
  for (const file of files) {
    for (const m of readFileSync(file, "utf8").matchAll(/https?:\/\/([^/\s)`"'|,]+)[^\s)`"'|,]*/g)) {
      const [url, host] = m;
      if (wholePlaceholder(host)) continue;
      if (placeholder(host)) {
        const literal = host.replace(/<[^>]*>|\{[^}]*\}/g, "x");
        if (!ALLOWED_HOSTS.some((re) => re.test(literal))) fail(file, `${url}: a placeholder host outside Pontive's domains`);
        continue;
      }
      if (ALLOWED_HOSTS.some((re) => re.test(host)) || ALLOWED_URLS.some((re) => re.test(url))) continue;
      fail(file, `${url}: ${host} is not on the allowlist (scripts/check.mjs ALLOWED_HOSTS); agent-facing files name only Pontive's hosts`);
    }
  }
}

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${skills.length} skills, ${Object.keys(manifests).length + 2} manifests${offline ? "" : `, ${urls.size} docs URLs`}: all good.`);
