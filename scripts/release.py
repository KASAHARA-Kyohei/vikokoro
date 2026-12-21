"""Validate release metadata before starting native builds."""
import argparse
import hashlib
import json
import shutil
import re
import tomllib
from pathlib import Path


def release_tag(root):
    def read_json(name):
        return json.loads((root / name).read_text(encoding="utf-8"))

    def read_toml(name):
        return tomllib.loads((root / "src-tauri" / name).read_text(encoding="utf-8"))

    version = read_json("src-tauri/tauri.conf.json")["version"]
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", version):
        raise ValueError(f"Expected a stable X.Y.Z version, got {version}")

    lock = read_json("package-lock.json")
    crate = read_toml("Cargo.toml")["package"]
    locked = next(p for p in read_toml("Cargo.lock")["package"]
                  if p["name"] == crate["name"] and "source" not in p)
    for name, package in [
        ("package.json", read_json("package.json")),
        ("package-lock.json", lock),
        ("package-lock.json root", lock["packages"][""]),
        ("Cargo.toml", crate),
        ("Cargo.lock", locked),
    ]:
        if package["version"] != version:
            raise ValueError(f"{name}: expected {version}, got {package['version']}")

    tag = f"v{version}"
    notes = root / "docs" / "releases" / f"{tag}.md"
    if not notes.is_file() or not notes.read_text(encoding="utf-8").strip():
        raise ValueError(f"Missing release notes: {notes}")
    return tag


def collect(version, source, dest):
    names = [
        f"vikokoro_{version}_aarch64.dmg",
        f"vikokoro_{version}_x64.dmg",
        f"vikokoro_{version}_x64-setup.exe",
        f"vikokoro_{version}_x64_en-US.msi",
        f"vikokoro_{version}_amd64.deb",
        f"vikokoro-{version}-1.x86_64.rpm",
    ]
    files = []
    for name in names:
        matches = list(source.rglob(name))
        if len(matches) != 1 or not matches[0].is_file() or not matches[0].stat().st_size:
            raise ValueError(f"Expected one non-empty installer: {name}")
        files.append(matches[0])

    dest.mkdir()
    with (dest / "SHA256SUMS.txt").open("w", encoding="ascii", newline="\n") as sums:
        for path in files:
            shutil.copyfile(path, dest / path.name)
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            sums.write(f"{digest}  {path.name}\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--collect", action="store_true",
                        help="Collect installers/ into a new assets/ directory")
    args = parser.parse_args()
    tag = release_tag(Path(__file__).resolve().parents[1])
    if args.collect:
        collect(tag[1:], Path("installers"), Path("assets"))
    print(tag)
