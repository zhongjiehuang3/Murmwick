# Current model selection

[English](flagship-model-review.md) · [简体中文](flagship-model-review.zh-CN.md)

The web workspace uses GPT-6.3 Astra for text and image input and GPT-Live-1.2 for voice with optional live video. Tasks use the selected model. See the [model catalogue](model-catalog.md) for integration details.

Each model entry links to the provider documentation. Prices and limits can change. The current catalogue excludes xAI integrations. Local tests use stubs and cannot confirm paid service availability, account permissions, regional access or production behaviour.

Edit the [reviewed model data](../research/official-models.json) and run `python3 -B scripts/build-catalog.py` to regenerate the runtime catalogue. Keep credentials and user data out of both files.
