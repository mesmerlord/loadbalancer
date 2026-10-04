#!/usr/bin/env node
// Manage LB routes stored in the config Worker.
//
//   lbctl list
//   lbctl add <name> (--host <h> [--host <h>...] | --regexp <re>) --backend <url> [--backend <url>...] [--insecure] [--priority <n>]
//   lbctl rm <name>
//   lbctl render                 show the Traefik config the LBs receive
//   lbctl export > routes.json   / lbctl import routes.json
//   lbctl history                / lbctl rollback <version>
//
// Reads LB_CONFIG_URL and LB_ADMIN_TOKEN from the environment or from ../.env.deploy.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const env = { ...loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env.deploy")), ...process.env };
const base = env.LB_CONFIG_URL?.replace(/\/+$/, "");
const token = env.LB_ADMIN_TOKEN;
if (!base || !token) die("LB_CONFIG_URL and LB_ADMIN_TOKEN must be set (env or .env.deploy)");

const [cmd, ...args] = process.argv.slice(2);

switch (cmd) {
  case "list":
  case undefined: {
    const doc = await api("GET", "/v1/routes");
    console.log(`v${doc.version}  updated ${doc.updatedAt ?? "never"}  (${doc.note ?? ""})\n`);
    for (const r of doc.routes) {
      const match = r.hosts ? r.hosts.join(", ") : `/${r.hostRegexp}/`;
      const extra = [r.insecureSkipVerify && "skip-verify", r.priority && `priority ${r.priority}`].filter(Boolean);
      console.log(`${r.name.padEnd(16)} ${match}\n${"".padEnd(16)} -> ${r.backends.join(", ")}${extra.length ? `  [${extra.join(", ")}]` : ""}`);
    }
    break;
  }
  case "add": {
    const [name, ...rest] = args;
    if (!name) die("usage: lbctl add <name> --host <h> --backend <url>");
    const opts = parseFlags(rest);
    const route = { backends: opts.backend ?? [] };
    if (opts.host) route.hosts = opts.host;
    if (opts.regexp) route.hostRegexp = opts.regexp.at(-1);
    if (opts.insecure) route.insecureSkipVerify = true;
    if (opts.priority) route.priority = Number(opts.priority.at(-1));
    const doc = await api("PUT", `/v1/routes/${encodeURIComponent(name)}`, route);
    console.log(`saved ${name}, now at v${doc.version}`);
    break;
  }
  case "rm": {
    if (!args[0]) die("usage: lbctl rm <name>");
    const doc = await api("DELETE", `/v1/routes/${encodeURIComponent(args[0])}`);
    console.log(`removed ${args[0]}, now at v${doc.version}`);
    break;
  }
  case "render":
    console.log(JSON.stringify(await api("GET", "/v1/traefik"), null, 2));
    break;
  case "export": {
    const { routes } = await api("GET", "/v1/routes");
    console.log(JSON.stringify({ routes }, null, 2));
    break;
  }
  case "import": {
    if (!args[0]) die("usage: lbctl import <file.json>");
    const body = JSON.parse(readFileSync(args[0], "utf8"));
    const doc = await api("PUT", "/v1/routes", { routes: body.routes, note: body.note ?? `import ${args[0]}` });
    console.log(`imported ${doc.routes.length} routes, now at v${doc.version}`);
    break;
  }
  case "history":
    for (const h of await api("GET", "/v1/history")) console.log(`v${h.version}  ${h.updatedAt}  ${h.routes} routes  ${h.note}`);
    break;
  case "rollback": {
    if (!args[0]) die("usage: lbctl rollback <version>");
    const doc = await api("POST", `/v1/rollback/${args[0]}`);
    console.log(`rolled back to v${args[0]}'s routes, now at v${doc.version}`);
    break;
  }
  default:
    die(`unknown command ${cmd}`);
}

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) die(`${method} ${path}: HTTP ${res.status} ${data.error ?? ""}${data.details ? "\n  " + data.details.join("\n  ") : ""}`);
  return data;
}

function parseFlags(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const key = list[i].replace(/^--/, "");
    if (key === "insecure") out.insecure = true;
    else (out[key] ??= []).push(list[++i]);
  }
  return out;
}

function loadEnvFile(path) {
  try {
    return Object.fromEntries(
      readFileSync(path, "utf8")
        .split("\n")
        .filter((l) => /^[A-Z_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
  } catch {
    return {};
  }
}

function die(msg) {
  console.error(msg);
  process.exit(1);
}
