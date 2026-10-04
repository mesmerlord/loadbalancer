#!/usr/bin/env python3
"""Add or remove an LB IP from the proxied @ and www A records of every zone the token can see.

    dns_pool.py list
    dns_pool.py drain <ip>     remove the IP (refuses if a name would be left with no LB)
    dns_pool.py add <ip>       add the IP back (proxied)

Token: $CF_DNS_TOKEN or ~/.cloudflare/dns_token_20260923 (needs DNS:Edit + Zone:Read).
"""
import json
import os
import sys
import urllib.request

API = "https://api.cloudflare.com/client/v4"


def token():
    if os.environ.get("CF_DNS_TOKEN"):
        return os.environ["CF_DNS_TOKEN"]
    with open(os.path.expanduser("~/.cloudflare/dns_token_20260923")) as f:
        return f.read().strip()


TOKEN = token()


def api(method, path, body=None):
    req = urllib.request.Request(
        API + path,
        method=method,
        data=json.dumps(body).encode() if body else None,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        data = json.load(res)
    if not data.get("success"):
        raise SystemExit(f"{method} {path}: {data.get('errors')}")
    return data["result"]


def pool():
    """Yields (zone, name, [A records]) for @ and www of every zone."""
    for z in api("GET", "/zones?per_page=50"):
        for name in (z["name"], "www." + z["name"]):
            yield z, name, api("GET", f"/zones/{z['id']}/dns_records?type=A&name={name}")


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("list", "drain", "add"):
        raise SystemExit(__doc__)
    cmd, ip = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else None)
    if cmd != "list" and not ip:
        raise SystemExit(__doc__)

    for z, name, recs in pool():
        ips = sorted(r["content"] for r in recs)
        if cmd == "drain":
            mine = [r for r in recs if r["content"] == ip]
            if mine and len(recs) == len(mine):
                raise SystemExit(f"refusing: {name} would have no A records left")
            for r in mine:
                api("DELETE", f"/zones/{z['id']}/dns_records/{r['id']}")
            ips = [i for i in ips if i != ip]
        elif cmd == "add" and ip not in ips:
            api("POST", f"/zones/{z['id']}/dns_records",
                {"type": "A", "name": name, "content": ip, "proxied": True, "ttl": 1, "comment": "LB pool"})
            ips = sorted(ips + [ip])
        print(f"{name:24} {', '.join(ips)}")


if __name__ == "__main__":
    main()
