# loadbalancer

Edge load balancers for aieasypic, mtlwuxia and the wuxia/novel sites.

```
Cloudflare (proxied @ + www A records, one per LB)
  └─> LB servers: traefik + fetcher (/opt/lb)
        └─> backends, with X-Custom-Auth added to every request

Config Worker (lb-config, KV-backed)
  <── each LB's fetcher polls every 3 min
  <── scripts/lbctl.mjs edits routes
```

- **worker/**: Cloudflare Worker that stores routes in KV and renders them into Traefik dynamic config.
- **lb/**: what runs on each LB server. `fetcher` pulls the config every 3 minutes and writes `dynamic/routes.yml`; Traefik hot-reloads it.
- **scripts/**: `lbctl.mjs` (routes), `deploy.sh` (install/update an LB), `dns_pool.py` (add/remove an LB from DNS).

Secrets live in `.env.deploy` (gitignored): `LB_CONFIG_URL`, `LB_TOKEN` (LBs, read-only), `LB_ADMIN_TOKEN` (lbctl), `BACKEND_AUTH_VALUE`, `ADMIN_PASSWORD` and `SESSION_SECRET` (admin UI).

## Failure behaviour

- Worker down or returning junk: the fetcher logs it and leaves `routes.yml` alone, so the LB keeps serving the last good config, including across restarts and reboots.
- Config change: Traefik swaps routes in memory; in-flight requests finish normally.
- Fresh server with no config: Traefik doesn't start until the first fetch succeeds.
- The Worker refuses to render a config without the `X-Custom-Auth` value, and the fetcher rejects one without it.

## Routes

Each route matches either exact `hosts` or a `hostRegexp` (Go RE2) and forwards to one or more `backends`. Exact hosts always beat regexps; within each group the earlier route wins. Set `priority` to override.

```bash
node scripts/lbctl.mjs list
node scripts/lbctl.mjs add mysite --host mysite.com --host www.mysite.com --backend http://1.2.3.4
node scripts/lbctl.mjs add api --host api.mysite.com --backend https://1.2.3.4 --insecure   # self-signed backend
node scripts/lbctl.mjs rm mysite
node scripts/lbctl.mjs history
node scripts/lbctl.mjs rollback 7
node scripts/lbctl.mjs render        # exact Traefik config the LBs get
```

Changes reach every LB within about 4 minutes: up to 60s of KV propagation plus the 3-minute poll. A new domain also needs its DNS pointed at the LBs (`dns_pool.py` only manages zones the token can see).

## Admin UI

**https://lb-config.mesmer.workers.dev/admin**: log in with `ADMIN_PASSWORD` from `.env.deploy`.

- List routes in order, add/edit/delete them (hosts or regexp, backends, skip-verify, priority) and move them up or down.
- See the current version, the history with one-click rollback, and the rendered Traefik config (backend auth value hidden).
- Every change goes through the same validation and history as lbctl; UI notes start with `ui:`. If someone else saved in the meantime, the save is refused and the page reloads.

Login sets an 8-hour HttpOnly, Secure, SameSite=Strict cookie signed with `SESSION_SECRET`. Changing either `ADMIN_PASSWORD` or `SESSION_SECRET` (`npx wrangler secret put ...`) logs everyone out. A wrong password costs 1.5 seconds.

## Deploying an LB

```bash
python3 scripts/dns_pool.py drain <ip>      # take it out of DNS, wait for connections to drop
scripts/deploy.sh <ip>                      # add --stop-legacy when replacing the old ~/aieasypic/loadbalancer setup
curl -H 'Host: aieasypic.com' http://<ip>/robots.txt
python3 scripts/dns_pool.py add <ip>
```

On the server: `cd /opt/lb && docker compose logs -f fetcher`.

## Worker setup (once)

```bash
cd worker && npm install
npx wrangler kv namespace create LB_KV       # put the id in wrangler.jsonc
npx wrangler secret put LB_TOKEN             # values from .env.deploy
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put BACKEND_AUTH_VALUE
npx wrangler secret put ADMIN_PASSWORD       # admin UI login
npx wrangler secret put SESSION_SECRET       # signs the UI session cookie
npx wrangler deploy
node ../scripts/lbctl.mjs import routes.seed.json
```
