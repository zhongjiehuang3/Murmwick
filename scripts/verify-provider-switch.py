#!/usr/bin/env python3
"""Exercise the actual package and a second, synthetic compatible provider without changing a build or calling a model."""
import copy
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
select = runpy.run_path(str(ROOT / "scripts/build-catalog.py"))["select"]
data = json.loads((ROOT / "research/official-models.json").read_text(encoding="utf-8"))
original = select(data)
profile = copy.deepcopy(data["integrations"][data["activeProvider"]])
other = "fixture" if data["activeProvider"] != "fixture" else "alternate"
host = (
    "api.fixture.invalid"
    if not profile["baseUrl"].startswith("https://api.fixture.invalid/")
    else "alt.fixture.invalid"
)
profile.update(name="Fixture", baseUrl=f"https://{host}/v2")
for model, name in zip(profile["models"], ["fixture-text", "fixture-voice"]):
    model.update(id=name, name=name)
data["integrations"][other] = profile
assert select(data) == original  # Inactive entries must never ship.
data["activeProvider"] = other
catalog, links = select(data)
assert set(links) == {other}
assert catalog["chatModes"]["max"]["model"] == "fixture-text"
assert catalog["featured"]["primary"] == {
    other: {"general": f"{other}|fixture-text", "voice": f"{other}|fixture-voice"}
}

for invalid in [
    dict(baseUrl="http://localhost/v1"),
    dict(protocol="unknown"),
    dict(apiKey="forbidden"),
    dict(baseUrl="https://api.fixture.invalid/v1?key=sensitive"),
]:
    changed = copy.deepcopy(data)
    changed["integrations"][other].update(invalid)
    try:
        select(changed)
    except ValueError:
        continue
    raise AssertionError("Invalid integration accepted")

war = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "target/murmwick.war"
with tempfile.TemporaryDirectory() as temp:
    base = Path(temp)
    with zipfile.ZipFile(war) as archive:
        for name in archive.namelist():
            if name.startswith(("WEB-INF/classes/", "WEB-INF/lib/")):
                archive.extract(name, base)
    classes = base / "WEB-INF/classes"
    cp = os.pathsep.join([str(classes), str(base / "WEB-INF/lib/*"), temp])
    subprocess.run(
        ["javac", "-encoding", "UTF-8", "-cp", cp, "-d", temp,
         str(ROOT / "scripts/ProviderSwitchProbe.java")],
        check=True,
    )

    # Keep the OpenAI regression fixtures off this classpath. First check the
    # actual WAR untouched, then change only the extracted catalogue and links.
    for (current, urls), inactive in [(original, catalog), ((catalog, links), original[0])]:
        for name, value in [("catalog.json", current), ("api-platforms.json", urls)]:
            target = classes / name
            if current is original[0]:
                assert json.loads(target.read_text(encoding="utf-8")) == value
            else:
                target.write_text(json.dumps(value), encoding="utf-8")
        active = current["providers"][0]
        excluded = inactive["providers"][0]
        chat, live = current["models"]

        subprocess.run(
            [
                "java", "-ea", "-cp", cp, "com.murmwick.ProviderSwitchProbe",
                active["id"], active["baseUrl"], chat["id"], live["id"],
                excluded["id"], excluded["baseUrl"],
            ],
            check=True,
        )
        subprocess.run([os.environ.get("MURMWICK_NODE") or "node", "-e", """
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const app=fs.readFileSync(process.argv[1],'utf8'),catalog=require(process.argv[2]);
const ctx=vm.createContext({catalog,chatModeId:'max',$:id=>({value:id==='task'?'chat':catalog.providers[0].id})});
vm.runInContext(app.slice(app.indexOf('function configuredModel()'),app.indexOf('function validatedProviderContext('))+
 app.slice(app.indexOf('function liveVoiceModel('),app.indexOf('function refreshSearchControls(')),ctx);
assert.equal(ctx.selectedModel().id,catalog.models[0].id);
assert.equal(ctx.webSearchSupported(),true);
assert.equal(ctx.liveVoiceModel(catalog.models[1]),true);
assert.equal(ctx.liveVoiceModel({...catalog.models[1],provider:process.argv[3]}),false);
""", str(classes / "call-source/browser/app.js"), str(classes / "catalog.json"), excluded["id"]], check=True)
print("Selected WAR and isolated provider switch passed. No upstream requests.")
