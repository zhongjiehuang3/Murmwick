#!/usr/bin/env python3
"""Compile just the selected, reviewed profile for the web and desktop builds."""
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def select(data):
    key = data["activeProvider"]
    require(
        re.fullmatch(r"[a-z][a-z0-9_-]{0,31}", key) and key in data["integrations"],
        "Unknown provider",
    )
    profile = data["integrations"][key]
    require(
        set(profile) == {"protocol", "name", "baseUrl", "sources", "links", "models"},
        "Unexpected profile fields. Never include credentials.",
    )
    require(profile["protocol"] == "openai", "Unsupported protocol adapter")
    require(
        re.fullmatch(
            r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]+(?:/[A-Za-z0-9_-]+)+",
            profile["baseUrl"],
        ),
        "Expected an official HTTPS API base without userinfo, query, port or trailing slash",
    )
    # The existing OpenAI credential namespace must never be redirected.
    if key == "openai":
        require(urlsplit(profile["baseUrl"]).hostname == "api.openai.com", "Wrong OpenAI origin")

    links = profile["links"]
    require(set(links) == {"website", "keyUrl", "docsUrl", "note"}, "Invalid public links")
    for field in ("website", "keyUrl", "docsUrl"):
        url = urlsplit(links[field])
        require(
            url.scheme == "https" and url.hostname and not url.username and not url.password,
            "Expected HTTPS documentation links",
        )

    provider = {"id": key, **{k: profile[k] for k in ("name", "protocol", "baseUrl")}}
    models = []
    for model in profile["models"]:
        require(
            re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}", model["id"])
            and model["requiresKey"] is True
            and model["execution"] == "integrated"
            and model["batch"] is False
            and model["source"].startswith("https://"),
            "Invalid model definition",
        )
        models.append({
            **model,
            "uid": key + "|" + model["id"],
            "provider": key,
            "vendor": key,
            "sourceVendor": key,
            "providerName": provider["name"],
            "vendorName": provider["name"],
            "keyLabel": provider["name"] + " API Key",
        })

    # This adapter supports one multimodal chat and one live voice model.
    chat, live = models
    require(
        chat["id"] != live["id"]
        and set(chat["categories"]) == {"chat", "vision"}
        and live["categories"] == ["realtime"],
        "Missing chat or voice role",
    )
    chat["reasoningMode"] = provider["protocol"]
    live["reasoningMode"] = "none"
    require(
        chat["reasoning"] == list(data["chatModes"]) == ["low", "medium", "high", "xhigh", "max"]
        and chat["reasoningDefault"] in data["chatModes"],
        "Inconsistent reasoning modes",
    )

    modes = {
        effort: {"label": label, "model": chat["id"], "effort": effort}
        for effort, label in data["chatModes"].items()
    }
    defaults = {key: {"general": chat["uid"], "voice": live["uid"]}}
    return (
        {
            **{k: data[k] for k in ("updatedAt", "coverage", "noKeyNotice", "categories")},
            "providers": [provider],
            "models": models,
            "sources": profile["sources"],
            "featured": {
                "directions": ["general", "voice"],
                "primary": defaults,
                "preferredDefault": defaults,
            },
            "chatModes": modes,
        },
        {key: links},
    )


def build():
    data = json.loads((ROOT / "research/official-models.json").read_text(encoding="utf-8"))
    catalog, links = select(data)
    for name, value in [("catalog.json", catalog), ("api-platforms.json", links)]:
        path = ROOT / "src/main/resources" / name
        text = (
            json.dumps(value, ensure_ascii=False, indent=2) + "\n"
            if name == "api-platforms.json"
            else json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        )
        if not path.is_file() or path.read_bytes() != text.encode():
            path.write_bytes(text.encode())
    print("Official catalog:", data["activeProvider"], len(catalog["models"]), "models")


if __name__ == '__main__':
    build()
