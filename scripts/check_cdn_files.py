#!/usr/bin/env python3
"""Check that every file a data manifest names exists. Read-only.

Usage:
  check_cdn_files.py [base-url]                    HEAD every file the published manifest names
  check_cdn_files.py base-url --manifest FILE      same, for a manifest that is not published yet
  check_cdn_files.py --local DIR                   look for the files on disk under DIR
                                                   (DIR holds data/_manifest.json, e.g. app/public)

base-url is the CDN root, or the root plus /staging.
Exit status: 0 every file present, 1 at least one missing, 2 the manifest could not be used.
"""
import argparse
import concurrent.futures as cf
import json
import os
import sys
import time
import urllib.error
import urllib.request

DEFAULT_BASE = "https://storage.googleapis.com/off-the-pace-cdn"
ATTEMPTS = 3
RETRY_STATUS = {408, 429, 500, 502, 503, 504}


def named_paths(manifest):
    """Every file path the manifest names, as written in it (/data/...)."""
    paths = []

    def walk(node):
        kids = node.get("partitions") or node.get("subPartitions")
        if kids:
            for kid in kids:
                walk(kid)
        elif node.get("path", "").endswith(".parquet"):
            paths.append(node["path"])
        else:
            paths.append(node["path"] + ".parquet")

    for table in manifest["tables"]:
        walk(table)
    assistant = manifest.get("assistant")
    if assistant:
        paths += [card["path"] for card in assistant.get("cards", [])]
        paths.append("/data/assistant/catalogue.json")
    return paths


def head(url):
    """None when the URL answers a HEAD request, otherwise the HTTP status or error text."""
    error = None
    for attempt in range(ATTEMPTS):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30):
                return None
        except urllib.error.HTTPError as exc:
            if exc.code not in RETRY_STATUS:
                return exc.code
            error = exc.code
        except Exception as exc:  # dropped connection, DNS, timeout
            error = str(exc)
        if attempt + 1 < ATTEMPTS:
            time.sleep(1 + attempt)
    return error


def load_manifest(source):
    """Parse a manifest from a URL or a file path."""
    if source.startswith(("http://", "https://")):
        with urllib.request.urlopen(source, timeout=30) as response:
            return json.load(response)
    with open(source, encoding="utf-8") as handle:
        return json.load(handle)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("base", nargs="?", default=DEFAULT_BASE, help="CDN root URL (default: %(default)s)")
    parser.add_argument("--manifest", help="manifest file or URL (default: <base>/data/_manifest.json)")
    parser.add_argument("--local", metavar="DIR", help="check files on disk under DIR instead of over HTTP")
    args = parser.parse_args(argv)

    base = args.base.rstrip("/")
    if args.local:
        source = args.manifest or os.path.join(args.local, "data", "_manifest.json")
    else:
        source = args.manifest or base + "/data/_manifest.json"
    where = args.local or base

    try:
        manifest = load_manifest(source)
        paths = named_paths(manifest)
        version = manifest["version"]
    except Exception as exc:
        print(f"cannot use manifest {source}: {exc}", file=sys.stderr)
        return 2
    if not manifest["tables"] or not paths:
        print(f"manifest {source} names no tables", file=sys.stderr)
        return 2

    if args.local:
        bad = [("absent", p) for p in paths if not os.path.isfile(os.path.join(args.local, p.lstrip("/")))]
    else:
        with cf.ThreadPoolExecutor(16) as pool:
            results = pool.map(lambda p: (head(base + p), p), paths)
            bad = [(status, p) for status, p in results if status is not None]

    print(f"version {version}: {len(paths)} files named, {len(bad)} missing ({where})")
    for status, path in bad[:20]:
        print(" ", status, path)
    if len(bad) > 20:
        print(f"  ... and {len(bad) - 20} more")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
