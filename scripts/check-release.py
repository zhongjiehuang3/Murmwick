#!/usr/bin/env python3
"""Read-only checks for a Murmwick release on each production application host."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from urllib.request import ProxyHandler, build_opener

CLUSTER = Path("/var/lib/application-cluster")
WAR = Path("/var/lib/tomcat/webapps/murmwick.war")
APPLICATIONS = ("murmwick", "sumbrim", "ucost")


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def check_pins(candidate):
    monitor = json.loads((CLUSTER / "single-database/monitor.json").read_bytes())
    proof = Path(monitor["capacityValidationFile"]).read_bytes()
    require(
        hashlib.sha256(proof).hexdigest() == monitor["capacityValidationSha256"],
        "Capacity review digest mismatch.",
    )
    pins = monitor["capacityArtifacts"]
    review = json.loads(proof)
    require(
        review["status"] == "PASS" and review["artifacts"] == pins,
        "Capacity review and monitor disagree.",
    )
    for name, expected in pins.items():
        path = Path(name)
        require(
            not path.is_symlink() and digest(path) == expected,
            f"Unexpected active artifact: {name}",
        )
    require(
        pins[str(WAR)] == candidate,
        "Stop before installation. The candidate WAR requires a capacity release review on server 2.",
    )
    print(f"All {len(pins)} monitored artifacts and the candidate digest match the release review.")


def get(app, path, node):
    host = f"{app}.zhongjiehuang.com"
    # Select the node like the public switcher. Connecting to loopback
    # alone does not select the Tokyo cache or the local application.
    timeout = 60 if node == 4 and path == "cluster-health" else 15
    raw = subprocess.check_output(
        [
            "curl",
            "--disable",
            "--fail",
            "--silent",
            "--show-error",
            "--max-time",
            str(timeout),
            "--noproxy",
            "*",
            "--cookie",
            f"__Host-zh-node={node}",
            "--resolve",
            f"{host}:443:127.0.0.1",
            f"https://{host}/api/{path}",
        ]
    )
    return json.loads(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--candidate-sha256", help="Check a staged digest on server 2 before deployment"
    )
    args = parser.parse_args()
    config = json.loads((CLUSTER / "entry-formal.json").read_bytes())
    node = config["nodeId"]
    require(node in (1, 2, 4), "Unexpected application node.")
    if args.candidate_sha256 is not None:
        require(node == 2, "Run the candidate check on server 2.")
        check_pins(args.candidate_sha256)
        return
    current = digest(WAR)
    if node == 2:
        check_pins(current)
    port = int(config["admissionPort"])
    with build_opener(ProxyHandler({})).open(f"http://127.0.0.1:{port}/status", timeout=5) as reply:
        status = json.load(reply)
    require(status["fresh"] is True, "Stale admission status.")
    for name in (*APPLICATIONS, "portfolio"):
        require(node in status["healthyNodeIds"][name], f"{name} unavailable on node {node}.")
    for app in APPLICATIONS:
        require(get(app, "server", node)["serverId"] == node, f"{app} returned an unexpected node.")
        require(get(app, "cluster-health", node)["status"] == "ready", f"{app} is not ready.")
    require(get("www", "portfolio-rates", node), "Empty portfolio rates response.")
    print(f"Node {node} passed admission and HTTPS checks. WAR SHA-256 {current}")


if __name__ == "__main__":
    main()
