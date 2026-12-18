#!/usr/bin/env python3
"""Check the final WAR, including the embedded copies used by the source viewer."""

from pathlib import Path
import sys
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
PREFIX = "WEB-INF/classes/call-source/"


def check(artifact):
    files = {
        f"{group}/{source.name}": source
        for group, folder, pattern in (
            ("browser", "src/main/webapp", "*.js"),
            ("server", "src/main/java/com/murmwick", "*.java"),
        )
        for source in (ROOT / folder).glob(pattern)
    }
    with ZipFile(artifact) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise SystemExit("Duplicate entries in WAR")
        embedded = {n[len(PREFIX) :] for n in names if n.startswith(PREFIX) and not n.endswith("/")}
        if not files or embedded != files.keys():
            raise SystemExit(
                f"Unexpected source inventory in WAR: {sorted(embedded ^ files.keys())}"
            )
        stale = []
        for name, source in files.items():
            expected = source.read_bytes()
            if archive.read(PREFIX + name) != expected:
                stale.append(PREFIX + name)
            if name.startswith("browser/") and archive.read(source.name) != expected:
                stale.append(source.name)
        if stale:
            raise SystemExit("Outdated resources in WAR: " + ", ".join(sorted(stale)))
    print(f"Verified {len(files)} packaged sources against the checkout and browser scripts.")


if __name__ == "__main__":
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "target/murmwick.war")
