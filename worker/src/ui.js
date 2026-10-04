// HTML for the /admin page. Same look and login flow as the mediaRouter /config page:
// a server-rendered password form, then an editor that only talks to the /v1 admin endpoints.

const STYLE = `
:root{--bg:#0b1020;--panel:#141b30;--panel2:#1b2540;--line:#26314f;--txt:#e6ebf5;--mut:#8a97b5;--accent:#2563eb;--ok:#22c55e;--warn:#f59e0b}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--txt);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:900px;margin:0 auto;padding:32px 20px 64px}
h1{font-size:19px;margin:0 0 2px;font-weight:650}
h2{font-size:12px;text-transform:uppercase;letter-spacing:.7px;color:var(--mut);margin:28px 0 12px;font-weight:650}
.sub{color:var(--mut);font-size:13px;margin:0 0 8px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px;margin-top:12px}
label{display:block;color:var(--mut);font-size:12px;margin-bottom:5px;font-weight:550}
input[type=text],input[type=password]{width:100%;background:var(--panel2);border:1px solid var(--line);border-radius:8px;color:var(--txt);padding:9px 11px;font:inherit}
input:focus{outline:none;border-color:var(--accent)}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:9px 15px;font:inherit;font-weight:600;cursor:pointer}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--mut)}
button.danger{background:transparent;border:1px solid #7f1d1d;color:#fca5a5;padding:6px 10px}
table{width:100%;border-collapse:collapse;margin-top:6px}
th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);font-size:13px;vertical-align:middle}
th{color:var(--mut);font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.5px}
.badge{display:inline-block;font-size:11px;padding:1px 7px;border-radius:20px;font-weight:600}
.flash{border-radius:8px;padding:10px 13px;margin-top:12px;font-size:13px}
.flash.ok{background:rgba(34,197,94,.12);color:#86efac;border:1px solid rgba(34,197,94,.3)}
.flash.err{background:rgba(245,158,11,.12);color:#fcd34d;border:1px solid rgba(245,158,11,.3)}
code{background:var(--panel2);padding:1px 6px;border-radius:5px;font-size:12px}
.top{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}
`;

const APP_STYLE = `
button.sm,button.danger.sm{padding:5px 10px;font-size:12.5px;font-weight:550}
button:disabled{opacity:.35;cursor:default}
.busy button{pointer-events:none}
.top h2{margin-bottom:0}
.status{color:var(--mut);font-size:13px;margin-top:4px}
.status b{color:var(--txt);font-weight:600}
.badge.exact{background:rgba(34,197,94,.14);color:#86efac}
.badge.re{background:rgba(37,99,235,.18);color:#93c5fd}
.badge.warn{background:rgba(245,158,11,.15);color:#fcd34d}
.badge.cur{background:rgba(138,151,181,.15);color:var(--mut)}
#routes{padding:6px 14px}
.route{display:flex;gap:14px;justify-content:space-between;align-items:flex-start;padding:12px 0;border-bottom:1px solid var(--line)}
.route:last-child{border-bottom:0}
.route.editing{opacity:.45}
.rhead{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.idx{color:var(--mut);font-variant-numeric:tabular-nums;min-width:18px}
.rname{font-weight:650;font-size:15px}
.prio{color:var(--mut);font-size:12px}
.rline{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px;padding-left:26px}
.lbl{color:var(--mut);font-size:11px;text-transform:uppercase;letter-spacing:.5px;min-width:64px}
.ractions{display:flex;gap:6px;flex-shrink:0}
.empty{color:var(--mut);padding:10px 0}
.editor{border-color:var(--accent)}
.editor h3{margin:0;font-size:15px;font-weight:650}
.field{margin-top:14px}
.hint{color:var(--mut);font-size:12px;margin-top:4px}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.seg label{margin:0;padding:7px 14px;cursor:pointer;font-size:13px}
.seg label.on{background:var(--accent);color:#fff}
.seg input{display:none}
.lrow{display:flex;gap:6px;margin-bottom:6px}
.lrow input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
input[type=number]{width:160px;background:var(--panel2);border:1px solid var(--line);border-radius:8px;color:var(--txt);padding:9px 11px;font:inherit}
.check{display:flex;gap:8px;align-items:center;color:var(--txt);font-size:13px;font-weight:400;cursor:pointer}
.actions{display:flex;gap:8px;margin-top:18px}
.flash ul{margin:6px 0 0;padding-left:18px}
pre{margin:0;overflow:auto;max-height:520px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:#cbd5e1}
@media (max-width:640px){.route{flex-direction:column}.rline{padding-left:0}}
`;

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(title, body, style = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${STYLE}${style}</style></head><body><div class="wrap">${body}</div></body></html>`;
}

function flashHtml({ ok, err }) {
  if (err) return `<div class="flash err">${esc(err)}</div>`;
  if (ok) return `<div class="flash ok">${esc(ok)}</div>`;
  return "";
}

export function loginPage(flash) {
  return layout(
    "lb-config · login",
    `<h1>lb-config</h1>
<p class="sub">Enter the admin password to manage load balancer routes.</p>
${flashHtml(flash)}
<div class="panel"><form method="POST" action="/admin/login">
<label>Admin password</label>
<input type="password" name="password" autocomplete="current-password" required autofocus>
<div style="margin-top:12px"><button type="submit">Log in</button></div>
</form></div>`,
  );
}

export function appPage(flash, nonce) {
  return layout(
    "lb-config · routes",
    `<div class="top"><h1>lb-config routes</h1>
<form method="POST" action="/admin/logout"><button class="ghost" type="submit">Log out</button></form></div>
<p class="sub">Routes for the edge load balancers. Every LB picks up a change within about 4 minutes.
Exact-host routes always beat regexp routes; within each group the earlier route wins unless a priority is set.</p>
<div class="status" id="status">Loading…</div>
<div id="flash">${flashHtml(flash)}</div>
<div class="top"><h2>Routes</h2><button type="button" id="add" class="sm" disabled>Add route</button></div>
<div id="editor"></div>
<div class="panel" id="routes"><div class="empty">Loading…</div></div>
<h2>History</h2>
<div class="panel"><table><thead><tr><th>Version</th><th>Saved</th><th>Note</th><th>Routes</th><th></th></tr></thead>
<tbody id="history"></tbody></table></div>
<h2>Rendered Traefik config</h2>
<p class="sub">What <code>GET /v1/traefik</code> returns to the LBs, read-only. The backend auth header value is hidden here.</p>
<div class="panel"><pre id="preview">Loading…</pre></div>
<script nonce="${nonce}">const __name = (f) => f;
(${client})();</script>`,
    APP_STYLE,
  );
}

// Runs in the browser; it is serialized into the page, so it must not use anything from this module.
// Wrangler's bundler wraps functions in __name(...) calls, hence the no-op __name defined next to it.
function client() {
  const $ = (id) => document.getElementById(id);
  const state = { doc: null, history: [], editing: undefined, busy: false };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      location.href = "/admin?err=" + encodeURIComponent("Session expired, log in again.");
      throw new Error("session expired");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "HTTP " + res.status), { status: res.status, details: data.details });
    return data;
  }

  function errorBox(err, stripIndex) {
    const details = (err.details || []).map((d) => {
      const m = d.match(/^routes\[(\d+)\](?: \(.*?\))?: /);
      return m && Number(m[1]) === stripIndex ? d.slice(m[0].length) : d;
    });
    return h("div", { class: "flash err" }, h("b", {}, err.message), details.length > 0 && h("ul", {}, details.map((d) => h("li", {}, d))));
  }

  function flash(kind, msg) {
    $("flash").replaceChildren(kind === "err" ? errorBox(msg) : h("div", { class: "flash ok" }, msg));
  }

  const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : "never");

  async function load() {
    const [doc, history] = await Promise.all([api("GET", "/v1/routes"), api("GET", "/v1/history")]);
    state.doc = doc;
    state.history = history;
    render();
  }

  function render() {
    const doc = state.doc;
    $("status").replaceChildren(
      h("b", {}, "v" + doc.version),
      " · updated " + fmt(doc.updatedAt),
      doc.note ? " · " + doc.note : "",
      " · " + doc.routes.length + " route" + (doc.routes.length === 1 ? "" : "s"),
    );
    renderRoutes();
    renderHistory();
    loadPreview();
  }

  function renderRoutes() {
    const routes = state.doc.routes;
    const editing = state.editing !== undefined;
    $("add").disabled = editing;
    $("routes").replaceChildren(
      ...(routes.length ? routes.map((r, i) => routeRow(r, i, routes.length, editing)) : [h("div", { class: "empty" }, "No routes yet.")]),
    );
  }

  function routeRow(r, i, n, editing) {
    const auto = (r.hosts ? 20000 : 10000) - i;
    return h(
      "div",
      { class: "route" + (state.editing === r.name ? " editing" : "") },
      h(
        "div",
        {},
        h(
          "div",
          { class: "rhead" },
          h("span", { class: "idx" }, String(i + 1)),
          h("span", { class: "rname" }, r.name),
          h("span", { class: "badge " + (r.hosts ? "exact" : "re") }, r.hosts ? "exact hosts" : "regexp"),
          r.insecureSkipVerify && h("span", { class: "badge warn" }, "skip TLS verify"),
          h("span", { class: "prio" }, r.priority ? "priority " + r.priority : "priority " + auto + " (auto)"),
        ),
        h("div", { class: "rline" }, h("span", { class: "lbl" }, r.hosts ? "hosts" : "regexp"), r.hosts ? r.hosts.map((x) => h("code", {}, x)) : h("code", {}, r.hostRegexp)),
        h("div", { class: "rline" }, h("span", { class: "lbl" }, "backends"), r.backends.map((b) => h("code", {}, b))),
      ),
      h(
        "div",
        { class: "ractions" },
        h("button", { class: "ghost sm", title: "Move up", disabled: editing || i === 0, onclick: () => move(i, -1) }, "↑"),
        h("button", { class: "ghost sm", title: "Move down", disabled: editing || i === n - 1, onclick: () => move(i, 1) }, "↓"),
        h("button", { class: "ghost sm", disabled: editing, onclick: () => openEditor(r.name) }, "Edit"),
        h("button", { class: "danger sm", disabled: editing, onclick: () => remove(r) }, "Delete"),
      ),
    );
  }

  function renderHistory() {
    const doc = state.doc;
    const cur = h(
      "tr",
      {},
      h("td", {}, h("b", {}, "v" + doc.version), " ", h("span", { class: "badge cur" }, "current")),
      h("td", {}, fmt(doc.updatedAt)),
      h("td", {}, doc.note || ""),
      h("td", {}, String(doc.routes.length)),
      h("td", {}),
    );
    const rows = state.history.map((v) =>
      h(
        "tr",
        {},
        h("td", {}, "v" + v.version),
        h("td", {}, fmt(v.updatedAt)),
        h("td", {}, v.note || ""),
        h("td", {}, String(v.routes)),
        h("td", { style: "text-align:right" }, h("button", { class: "danger sm", onclick: () => rollback(v) }, "Roll back")),
      ),
    );
    $("history").replaceChildren(...(doc.version ? [cur] : []), ...rows);
  }

  async function loadPreview() {
    try {
      const cfg = await api("GET", "/v1/traefik");
      const headers = cfg?.http?.middlewares?.["backend-auth"]?.headers?.customRequestHeaders || {};
      for (const k of Object.keys(headers)) headers[k] = "(hidden)";
      $("preview").textContent = JSON.stringify(cfg, null, 2);
    } catch (err) {
      $("preview").textContent = err.message;
    }
  }

  // Every write sends the whole list plus the version it was based on, through PUT /v1/routes.
  async function save(routes, note) {
    const doc = await api("PUT", "/v1/routes", { routes, note: "ui: " + note, baseVersion: state.doc.version });
    state.doc = doc;
    state.history = await api("GET", "/v1/history");
    flash("ok", "Saved v" + doc.version + " (" + note + ").");
    render();
  }

  async function run(fn) {
    if (state.busy) return;
    state.busy = true;
    document.body.classList.add("busy");
    try {
      await fn();
    } finally {
      state.busy = false;
      document.body.classList.remove("busy");
    }
  }

  async function reloadAfterConflict(err) {
    if (err.status === 409) await load().catch(() => {});
  }

  function move(i, delta) {
    const routes = state.doc.routes.slice();
    const [r] = routes.splice(i, 1);
    routes.splice(i + delta, 0, r);
    return run(() =>
      save(routes, "move " + r.name + (delta < 0 ? " up" : " down")).catch(async (err) => {
        flash("err", err);
        await reloadAfterConflict(err);
      }),
    );
  }

  function remove(r) {
    const match = r.hosts ? r.hosts.join(", ") : "/" + r.hostRegexp + "/";
    if (!confirm('Delete route "' + r.name + '"?\n\n' + match + "\n\nThe LBs stop routing it within about 4 minutes.")) return;
    return run(() =>
      save(state.doc.routes.filter((x) => x.name !== r.name), "remove " + r.name).catch(async (err) => {
        flash("err", err);
        await reloadAfterConflict(err);
      }),
    );
  }

  function rollback(v) {
    const msg = "Roll back to the routes from v" + v.version + " (" + v.routes + " routes, " + fmt(v.updatedAt) + ")?\n\n";
    if (!confirm(msg + "This saves them as a new version, so it can be undone from this list.")) return;
    return run(async () => {
      try {
        state.doc = await api("POST", "/v1/rollback/" + v.version);
        state.history = await api("GET", "/v1/history");
        closeEditor();
        flash("ok", "Rolled back to v" + v.version + "'s routes, now v" + state.doc.version + ".");
        render();
      } catch (err) {
        flash("err", err);
      }
    });
  }

  function listEditor(values, placeholder, addLabel) {
    const box = h("div", {});
    const add = h("button", { type: "button", class: "ghost sm", onclick: () => addRow("").querySelector("input").focus() }, addLabel);
    function addRow(value) {
      const input = h("input", { type: "text", placeholder, spellcheck: "false", autocapitalize: "off", autocomplete: "off" });
      input.value = value;
      const row = h(
        "div",
        { class: "lrow" },
        input,
        h("button", { type: "button", class: "ghost sm", title: "Remove", onclick: () => (row.remove(), box.querySelector(".lrow") || addRow("")) }, "✕"),
      );
      box.insertBefore(row, add);
      return row;
    }
    box.append(add);
    (values.length ? values : [""]).forEach(addRow);
    box.values = () => [...box.querySelectorAll("input")].map((x) => x.value.trim()).filter(Boolean);
    return box;
  }

  function openEditor(name) {
    state.editing = name; // null for a new route
    const r = name == null ? { name: "", hosts: [], backends: [] } : state.doc.routes.find((x) => x.name === name);
    let mode = r.hostRegexp !== undefined ? "regexp" : "hosts";

    const nameInput = h("input", { type: "text", placeholder: "mysite", spellcheck: "false", autocapitalize: "off", autocomplete: "off" });
    nameInput.value = r.name;
    const hosts = listEditor(r.hosts || [], "www.example.com", "+ Add host");
    const regexp = h("input", { type: "text", placeholder: "^.*example.*$", spellcheck: "false", autocapitalize: "off", autocomplete: "off" });
    regexp.value = r.hostRegexp || "";
    const backends = listEditor(r.backends, "http://1.2.3.4 or https://host:8443", "+ Add backend");
    const insecure = h("input", { type: "checkbox" });
    insecure.checked = !!r.insecureSkipVerify;
    const priority = h("input", { type: "number", min: "1", max: "1000000", step: "1", placeholder: "auto" });
    priority.value = r.priority || "";
    const errors = h("div", {});

    const segLabels = ["hosts", "regexp"].map((m) =>
      h(
        "label",
        {},
        h("input", { type: "radio", name: "mode", value: m, checked: m === mode, onchange: () => ((mode = m), sync()) }),
        m === "hosts" ? "Exact hosts" : "Host regexp",
      ),
    );
    const hostsField = h("div", { class: "field" }, h("label", {}, "Hosts"), hosts);
    const regexpField = h(
      "div",
      { class: "field" },
      h("label", {}, "Host regexp"),
      regexp,
      h("div", { class: "hint" }, "Go RE2 syntax (no lookarounds or backreferences), matched against the Host header."),
    );
    function sync() {
      segLabels.forEach((l, i) => l.classList.toggle("on", ["hosts", "regexp"][i] === mode));
      hostsField.hidden = mode !== "hosts";
      regexpField.hidden = mode !== "regexp";
    }

    async function submit(e) {
      e.preventDefault();
      const route = { name: nameInput.value.trim() };
      if (mode === "hosts") route.hosts = hosts.values();
      else route.hostRegexp = regexp.value.trim();
      route.backends = backends.values();
      if (insecure.checked) route.insecureSkipVerify = true;
      if (priority.value.trim() !== "") route.priority = Number(priority.value);

      const routes = state.doc.routes.slice();
      let index = routes.length;
      let note = "add " + route.name;
      if (name != null) {
        index = routes.findIndex((x) => x.name === name);
        if (index < 0) return errors.replaceChildren(errorBox(new Error("Route " + name + " no longer exists. Cancel and start again.")));
        note = name === route.name ? "update " + name : "rename " + name + " to " + route.name;
      }
      routes[index] = route;
      await run(async () => {
        try {
          await save(routes, note);
          closeEditor();
        } catch (err) {
          errors.replaceChildren(errorBox(err, index));
          await reloadAfterConflict(err);
        }
      });
    }

    const form = h(
      "form",
      { class: "panel editor", novalidate: true, onsubmit: submit },
      h("h3", {}, name == null ? "Add route" : "Edit route " + name),
      h("div", { class: "field" }, h("label", {}, "Name"), nameInput, h("div", { class: "hint" }, "Lowercase letters, digits and dashes. Also used as the Traefik router and service name.")),
      h("div", { class: "field" }, h("label", {}, "Match"), h("div", { class: "seg" }, segLabels)),
      hostsField,
      regexpField,
      h("div", { class: "field" }, h("label", {}, "Backends"), backends, h("div", { class: "hint" }, "http(s)://host[:port], no path. Requests are spread across all of them.")),
      h("div", { class: "field" }, h("label", { class: "check" }, insecure, "Skip TLS verification (https backends with self-signed certs)")),
      h("div", { class: "field" }, h("label", {}, "Priority (optional)"), priority, h("div", { class: "hint" }, "Leave empty to rank by match type and position. Set 1–1000000 to override.")),
      errors,
      h("div", { class: "actions" }, h("button", { type: "submit" }, name == null ? "Add route" : "Save"), h("button", { type: "button", class: "ghost", onclick: closeEditor }, "Cancel")),
    );
    sync();
    $("editor").replaceChildren(form);
    renderRoutes();
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    nameInput.focus({ preventScroll: true });
  }

  function closeEditor() {
    state.editing = undefined;
    $("editor").replaceChildren();
    if (state.doc) renderRoutes();
  }

  $("add").addEventListener("click", () => openEditor(null));
  document.addEventListener("keydown", (e) => e.key === "Escape" && state.editing !== undefined && closeEditor());
  if (location.search) history.replaceState(null, "", location.pathname);
  load().catch((err) => flash("err", err));
}
