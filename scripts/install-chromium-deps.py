#!/usr/bin/env python3
"""Fetch the few Debian libraries Chromium needs into a local prefix.

The workspace image has no root and no apt sources, so we resolve the missing
sonames against the public Debian bookworm index, download the .debs and unpack
them under /workspace/.local/chromedeps. Nothing outside the workspace changes.

Usage: python3 scripts/install-chromium-deps.py
Then:  export LD_LIBRARY_PATH=/workspace/.local/chromedeps/usr/lib/x86_64-linux-gnu
"""
import lzma
import os
import subprocess
import sys
import urllib.request

CACHE = "/workspace/.cache/chromedeps"
PREFIX = "/workspace/.local/chromedeps"
INDEX_URL = "https://deb.debian.org/debian/dists/bookworm/main/binary-amd64/Packages.xz"
MIRROR = "https://deb.debian.org/debian/"

# soname -> Debian package providing it (bookworm amd64)
WANTED = {
    "libnspr4.so": "libnspr4",
    "libnss3.so": "libnss3",
    "libnssutil3.so": "libnss3",
    "libasound.so.2": "libasound2",
    "libatk-1.0.so.0": "libatk1.0-0",
    "libatk-bridge-2.0.so.0": "libatk-bridge2.0-0",
    "libatspi.so.0": "libatspi2.0-0",
    "libdbus-1.so.3": "libdbus-1-3",
    "libXcomposite.so.1": "libxcomposite1",
    "libXdamage.so.1": "libxdamage1",
    "libXfixes.so.3": "libxfixes3",
    "libXrandr.so.2": "libxrandr2",
    "libxkbcommon.so.0": "libxkbcommon0",
}

BLACKLIST = {"libc6", "libgcc-s1", "libstdc++6", "base-files", "dpkg", "debconf", "init-system-helpers", "usr-is-merged"}


def fetch(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with urllib.request.urlopen(url, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())


def parse_index():
    path = os.path.join(CACHE, "Packages.xz")
    fetch(INDEX_URL, path)
    text = lzma.open(path, "rt", encoding="utf-8", errors="ignore").read()
    pkgs = {}
    for stanza in text.split("\n\n"):
        fields = {}
        for line in stanza.split("\n"):
            if line.startswith(" ") or ":" not in line:
                continue
            k, v = line.split(":", 1)
            fields[k] = v.strip()
        if "Package" in fields:
            pkgs[fields["Package"]] = {
                "version": fields.get("Version", ""),
                "filename": fields.get("Filename", ""),
                "depends": fields.get("Depends", ""),
            }
    return pkgs


def deps_of(spec):
    out = []
    for group in spec.split(","):
        group = group.strip()
        if not group:
            continue
        for alt in group.split("|"):
            name = alt.strip().split(" ")[0].split("(")[0].strip()
            if name:
                out.append(name)
                break
    return out


def main():
    pkgs = parse_index()
    queue = list(dict.fromkeys(WANTED.values()))
    seen = set()
    while queue:
        name = queue.pop(0)
        if name in seen or name in BLACKLIST:
            continue
        pkg = pkgs.get(name)
        if not pkg:
            continue
        seen.add(name)
        for dep in deps_of(pkg["depends"]):
            if dep not in seen:
                queue.append(dep)

    print(f"resolved {len(seen)} packages")
    os.makedirs(PREFIX, exist_ok=True)
    for name in sorted(seen):
        pkg = pkgs[name]
        filename = pkg["filename"]
        deb = os.path.join(CACHE, os.path.basename(filename))
        print("  ", name, pkg["version"])
        fetch(MIRROR + filename, deb)
        subprocess.run(["dpkg-deb", "-x", deb, PREFIX], check=True)

    libdir = os.path.join(PREFIX, "usr/lib/x86_64-linux-gnu")
    print("\nunpacked to", libdir)
    env = dict(os.environ, LD_LIBRARY_PATH=libdir)
    chrome = "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
    res = subprocess.run(["ldd", chrome], capture_output=True, text=True, env=env)
    missing = sorted({line.split("=>")[0].strip() for line in res.stdout.split("\n") if "not found" in line})
    print("still missing:", missing or "none")
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
