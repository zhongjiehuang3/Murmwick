#!/usr/bin/env python3
"""Build the shared catalogue and keep the chat and voice routes in sync."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
data = json.loads((ROOT / 'research/official-models.json').read_text(encoding='utf-8'))
chat, live = data['models']
assert [p['id'] for p in data['providers']] == ['openai']
assert [chat['id'], live['id']] == ['gpt-6.3-astra', 'gpt-live-1.2']
for model in data['models']:
    assert model['provider'] == model['vendor'] == 'openai'
    assert model['uid'] == 'openai|' + model['id']
    assert model['description'] and model['source'].startswith('https://developers.openai.com/')
    assert model['requiresKey'] and model['execution'] == 'integrated' and not model['batch']
assert list(data['chatModes']) == chat['reasoning'] == ['low', 'medium', 'high', 'xhigh', 'max']
assert chat['reasoningDefault'] in chat['reasoning']
for effort, mode in data['chatModes'].items():
    assert mode == {'label': mode['label'], 'model': chat['id'], 'effort': effort}
for key in ('primary', 'preferredDefault'):
    assert data['featured'][key] == {'openai': {'general': chat['uid'], 'voice': live['uid']}}
catalog = ROOT / 'src/main/resources/catalog.json'
content = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
if not catalog.is_file() or catalog.read_bytes() != content:
    catalog.write_bytes(content)
print(f"Official catalog: {len(data['models'])} OpenAI integrations")
