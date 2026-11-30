#!/usr/bin/env python3
"""Check a models folder against its own manifest.json before it is published. Read-only.

Usage:
  check_models.py DIR          every model in DIR/manifest.json has its .onnx file in DIR,
                               and the file's sha256 equals the manifest's onnx_sha256
  check_models.py DIR --list   print the .onnx file names the manifest lists

Exit status: 0 consistent, 1 otherwise.
"""
import argparse
import hashlib
import json
import os
import sys


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def load_models(models_dir):
    """The manifest's model entries; raises ValueError when there is nothing to check against."""
    path = os.path.join(models_dir, "manifest.json")
    try:
        with open(path, encoding="utf-8") as handle:
            models = json.load(handle)["models"]
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise ValueError(f"cannot read the model list from {path}: {exc!r}") from exc
    if not isinstance(models, list) or not models or not all(isinstance(m, dict) for m in models):
        raise ValueError(f"{path} lists no models")
    for model in models:
        name = model.get("onnx")
        if not name or os.path.basename(name) != name:
            raise ValueError(f"{path}: model {model.get('name', '?')} has no usable onnx file name")
    return models


def problems(models_dir, models):
    found = []
    for model in models:
        name, expected = model["onnx"], model.get("onnx_sha256")
        path = os.path.join(models_dir, name)
        if not os.path.isfile(path):
            found.append(f"missing  {name}")
        elif not expected:
            found.append(f"no onnx_sha256 in the manifest for {name}")
        else:
            actual = sha256_file(path)
            if actual != expected.lower():
                found.append(f"sha256 mismatch  {name}  manifest {expected[:12]}  file {actual[:12]}")
    return found


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("models_dir")
    parser.add_argument("--list", action="store_true", help="print the listed .onnx file names")
    args = parser.parse_args(argv)

    try:
        models = load_models(args.models_dir)
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 1
    if args.list:
        print("\n".join(m["onnx"] for m in models))
        return 0
    found = problems(args.models_dir, models)
    for line in found:
        print(f"  {line}", file=sys.stderr)
    print(f"models: {len(models)} listed, {len(found)} problem(s) ({args.models_dir})")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
