// Config service for the Traefik edge load balancers.
//
// LBs poll GET /v1/traefik with LB_TOKEN and get a ready-to-use Traefik dynamic config.
// Routes are edited through the admin endpoints with ADMIN_TOKEN, normally via scripts/lbctl.mjs,
// or in the browser at /admin, which logs in with ADMIN_PASSWORD and then calls the same endpoints.

import { appPage, loginPage } from "./ui.js";

const ROUTES_KEY = "routes";
const HISTORY_PREFIX = "history:";
const HISTORY_KEEP = 20;
const MAX_ROUTES = 500;

const ROUTE_KEYS = new Set(["name", "hosts", "hostRegexp", "backends", "insecureSkipVerify", "priority"]);
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const HOST_RE = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

const SESSION_COOKIE = "lb_sess";
const SESSION_TTL = 8 * 60 * 60; // seconds
const LOGIN_FAIL_DELAY_MS = 1500;

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message, details: err.details }, err.status);
      console.error(err);
      return json({ error: "internal error" }, 500);
    }
  },
};

async function handle(req, env) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/" || path === "/admin" || path.startsWith("/admin/")) return handleUi(req, env, url, path);

  const role = await authRole(req, env);
  if (!role) throw new HttpError(401, "unauthorized");

  if (req.method === "GET" && path === "/v1/traefik") {
    const doc = await loadRoutes(env);
    if (!doc || doc.routes.length === 0) throw new HttpError(503, "no routes configured");
    return json(render(doc, env), 200, { "X-Config-Version": String(doc.version) });
  }

  if (role !== "admin") throw new HttpError(403, "forbidden");

  if (path === "/v1/routes") {
    if (req.method === "GET") return json((await loadRoutes(env)) ?? emptyDoc());
    if (req.method === "PUT") {
      const body = await readJson(req);
      // The UI sends the version it was looking at so it can't silently overwrite someone else's change.
      if (body.baseVersion !== undefined) {
        const current = (await loadRoutes(env))?.version ?? 0;
        if (body.baseVersion !== current)
          throw new HttpError(409, `routes changed since you loaded them (now v${current}), reload and try again`);
      }
      return json(await saveRoutes(env, body.routes, body.note || "replace all"));
    }
  }

  const routeMatch = path.match(/^\/v1\/routes\/([^/]+)$/);
  if (routeMatch) {
    const name = decodeURIComponent(routeMatch[1]);
    const doc = (await loadRoutes(env)) ?? emptyDoc();
    const exists = doc.routes.some((r) => r.name === name);
    if (req.method === "PUT") {
      // Replacing a route keeps its position, a new route goes to the end.
      const route = { ...(await readJson(req)), name };
      const routes = exists ? doc.routes.map((r) => (r.name === name ? route : r)) : [...doc.routes, route];
      return json(await saveRoutes(env, routes, `${exists ? "update" : "add"} ${name}`));
    }
    if (req.method === "DELETE") {
      if (!exists) throw new HttpError(404, `no route named ${name}`);
      return json(await saveRoutes(env, doc.routes.filter((r) => r.name !== name), `remove ${name}`));
    }
  }

  if (req.method === "GET" && path === "/v1/history") {
    const list = await env.LB_KV.list({ prefix: HISTORY_PREFIX });
    const docs = await Promise.all(list.keys.map((k) => env.LB_KV.get(k.name, "json")));
    return json(
      docs
        .filter(Boolean)
        .map((d) => ({ version: d.version, updatedAt: d.updatedAt, note: d.note, routes: d.routes.length }))
        .sort((a, b) => b.version - a.version),
    );
  }

  const rollbackMatch = path.match(/^\/v1\/rollback\/(\d+)$/);
  if (req.method === "POST" && rollbackMatch) {
    const version = Number(rollbackMatch[1]);
    const old = await env.LB_KV.get(historyKey(version), "json");
    if (!old) throw new HttpError(404, `version ${version} is not in history`);
    return json(await saveRoutes(env, old.routes, `rollback to v${version}`));
  }

  throw new HttpError(404, "not found");
}

async function authRole(req, env) {
  const header = req.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token) {
    if (env.ADMIN_TOKEN && safeEqual(token, env.ADMIN_TOKEN)) return "admin";
    if (env.LB_TOKEN && safeEqual(token, env.LB_TOKEN)) return "lb";
    return null;
  }
  // Browser session from /admin. SameSite=Strict keeps the cookie off cross-site requests;
  // writes must also come from our own origin.
  if (!(await hasSession(req, env))) return null;
  if (req.method !== "GET" && req.headers.get("Origin") !== new URL(req.url).origin) return null;
  return "admin";
}

function safeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}

// ---------- admin UI ----------

async function handleUi(req, env, url, path) {
  if (path === "/") return redirect("/admin");
  const ready = Boolean(env.ADMIN_PASSWORD && env.SESSION_SECRET);

  if (req.method === "GET" && path === "/admin") {
    const flash = { ok: url.searchParams.get("ok"), err: url.searchParams.get("err") };
    if (!ready) flash.err = "Admin UI is not set up: the ADMIN_PASSWORD and SESSION_SECRET secrets are missing.";
    const nonce = crypto.randomUUID();
    return html((await hasSession(req, env)) ? appPage(flash, nonce) : loginPage(flash), nonce);
  }

  if (req.method === "POST" && path === "/admin/login") {
    if (!ready) return redirect("/admin");
    const form = await req.formData().catch(() => null);
    const password = String(form?.get("password") ?? "");
    if (!(await passwordOk(password, env))) {
      await new Promise((r) => setTimeout(r, LOGIN_FAIL_DELAY_MS));
      return redirect("/admin?err=" + encodeURIComponent("Incorrect password."));
    }
    const exp = String(Date.now() + SESSION_TTL * 1000);
    const cookie = sessionCookie(req, `${exp}.${await sessionSig(env, exp)}`, SESSION_TTL);
    return redirect("/admin?ok=" + encodeURIComponent("Logged in."), cookie);
  }

  if (req.method === "POST" && path === "/admin/logout") {
    return redirect("/admin?ok=" + encodeURIComponent("Logged out."), sessionCookie(req, "", 0));
  }

  throw new HttpError(404, "not found");
}

async function passwordOk(password, env) {
  // Hash both sides first so the comparison takes the same time whatever the input length.
  const [a, b] = await Promise.all([sha256(password), sha256(env.ADMIN_PASSWORD)]);
  return safeEqual(a, b);
}

async function hasSession(req, env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return false;
  const [exp, sig] = getCookie(req, SESSION_COOKIE).split(".");
  if (!sig || !(Number(exp) > Date.now())) return false;
  return safeEqual(sig, await sessionSig(env, exp));
}

// Signing over the password too means changing it ends every session.
async function sessionSig(env, exp) {
  const enc = new TextEncoder();
  const algo = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET), algo, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${exp}.${env.ADMIN_PASSWORD}`)));
}

async function sha256(s) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function getCookie(req, name) {
  for (const part of (req.headers.get("Cookie") || "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return "";
}

function sessionCookie(req, value, maxAge) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

function redirect(location, cookie) {
  const headers = { location, "cache-control": "no-store" };
  if (cookie) headers["set-cookie"] = cookie;
  return new Response(null, { status: 303, headers });
}

function html(body, nonce) {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        "style-src 'unsafe-inline'",
        "connect-src 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
      ].join("; "),
      "referrer-policy": "same-origin",
    },
  });
}

// ---------- storage ----------

function emptyDoc() {
  return { version: 0, updatedAt: null, note: null, routes: [] };
}

function historyKey(version) {
  return HISTORY_PREFIX + String(version).padStart(8, "0");
}

async function loadRoutes(env) {
  return env.LB_KV.get(ROUTES_KEY, "json");
}

async function saveRoutes(env, routes, note) {
  const errors = validateRoutes(routes);
  if (errors.length) throw new HttpError(400, "invalid routes", errors);

  const prev = await loadRoutes(env);
  const doc = {
    version: (prev?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    note,
    routes: routes.map(normalizeRoute),
  };
  if (prev) await env.LB_KV.put(historyKey(prev.version), JSON.stringify(prev));
  await env.LB_KV.put(ROUTES_KEY, JSON.stringify(doc));

  const list = await env.LB_KV.list({ prefix: HISTORY_PREFIX });
  const stale = list.keys.map((k) => k.name).sort().slice(0, -HISTORY_KEEP);
  await Promise.all(stale.map((k) => env.LB_KV.delete(k)));
  return doc;
}

async function readJson(req) {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "body must be JSON");
  }
}

// ---------- validation ----------

function validateRoutes(routes) {
  if (!Array.isArray(routes)) return ["routes must be an array"];
  if (routes.length > MAX_ROUTES) return [`at most ${MAX_ROUTES} routes`];

  const errors = [];
  const names = new Set();
  const hosts = new Map();
  routes.forEach((r, i) => {
    const at = `routes[${i}]${r && r.name ? ` (${r.name})` : ""}`;
    if (!r || typeof r !== "object" || Array.isArray(r)) return errors.push(`${at}: must be an object`);

    for (const key of Object.keys(r)) if (!ROUTE_KEYS.has(key)) errors.push(`${at}: unknown field "${key}"`);

    if (typeof r.name !== "string" || !NAME_RE.test(r.name)) errors.push(`${at}: name must match ${NAME_RE}`);
    else if (names.has(r.name)) errors.push(`${at}: duplicate name`);
    else names.add(r.name);

    if ((r.hosts === undefined) === (r.hostRegexp === undefined)) {
      errors.push(`${at}: set exactly one of "hosts" or "hostRegexp"`);
    } else if (r.hosts !== undefined) {
      if (!Array.isArray(r.hosts) || r.hosts.length === 0) errors.push(`${at}: hosts must be a non-empty array`);
      else
        for (const h of r.hosts) {
          if (typeof h !== "string" || !HOST_RE.test(h.toLowerCase())) errors.push(`${at}: invalid host "${h}"`);
          else if (hosts.has(h.toLowerCase())) errors.push(`${at}: host ${h} is already used by ${hosts.get(h.toLowerCase())}`);
          else hosts.set(h.toLowerCase(), r.name);
        }
    } else {
      errors.push(...validateRegexp(r.hostRegexp).map((e) => `${at}: ${e}`));
    }

    if (!Array.isArray(r.backends) || r.backends.length === 0) errors.push(`${at}: backends must be a non-empty array`);
    else for (const b of r.backends) if (!normalizeBackend(b)) errors.push(`${at}: invalid backend "${b}" (want http(s)://host[:port])`);

    if (r.insecureSkipVerify !== undefined && typeof r.insecureSkipVerify !== "boolean")
      errors.push(`${at}: insecureSkipVerify must be true or false`);
    if (r.priority !== undefined && !(Number.isInteger(r.priority) && r.priority >= 1 && r.priority <= 1_000_000))
      errors.push(`${at}: priority must be an integer from 1 to 1000000`);
  });
  return errors;
}

function validateRegexp(re) {
  if (typeof re !== "string" || re.length === 0 || re.length > 200) return ["hostRegexp must be a 1-200 char string"];
  if (re.includes("`")) return ["hostRegexp cannot contain backticks"];
  // Traefik uses Go's RE2, which has no lookarounds or backreferences.
  if (/\(\?<?[=!]|\\[1-9]/.test(re)) return ["hostRegexp cannot use lookarounds or backreferences"];
  try {
    new RegExp(re);
  } catch (e) {
    return [`hostRegexp does not compile: ${e.message}`];
  }
  return [];
}

function normalizeBackend(b) {
  if (typeof b !== "string") return null;
  let u;
  try {
    u = new URL(b);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== "/" && u.pathname !== "") return null;
  return `${u.protocol}//${u.host}`;
}

function normalizeRoute(r) {
  const out = { name: r.name };
  if (r.hosts) out.hosts = r.hosts.map((h) => h.toLowerCase());
  else out.hostRegexp = r.hostRegexp;
  out.backends = r.backends.map(normalizeBackend);
  if (r.insecureSkipVerify) out.insecureSkipVerify = true;
  if (r.priority) out.priority = r.priority;
  return out;
}

// ---------- rendering ----------

function render(doc, env) {
  // Never hand out a config that would forward requests without the backend auth header.
  if (!env.BACKEND_AUTH_HEADER || !env.BACKEND_AUTH_VALUE) throw new Error("BACKEND_AUTH_HEADER/VALUE not set");

  const routers = {};
  const services = {};
  doc.routes.forEach((r, i) => {
    // Exact hosts beat patterns; within each group the earlier route wins.
    const priority = r.priority ?? (r.hosts ? 20_000 : 10_000) - i;
    routers[r.name] = {
      rule: r.hosts ? r.hosts.map((h) => `Host(\`${h}\`)`).join(" || ") : `HostRegexp(\`${r.hostRegexp}\`)`,
      entryPoints: ["web"],
      middlewares: ["csrf", "backend-auth"],
      service: r.name,
      priority,
    };
    services[r.name] = {
      loadBalancer: {
        servers: r.backends.map((url) => ({ url })),
        ...(r.insecureSkipVerify ? { serversTransport: "skipverify" } : {}),
      },
    };
  });

  return {
    http: {
      routers,
      services,
      middlewares: {
        csrf: { headers: { hostsProxyHeaders: ["X-CSRFToken"] } },
        "backend-auth": { headers: { customRequestHeaders: { [env.BACKEND_AUTH_HEADER]: env.BACKEND_AUTH_VALUE } } },
      },
      // Disable HTTP/2 to origin so all traffic isn't head-of-line blocked on a single TCP connection over long RTT.
      serversTransports: { skipverify: { insecureSkipVerify: true, disableHTTP2: true } },
    },
  };
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}
