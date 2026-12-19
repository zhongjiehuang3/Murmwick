# Web model catalogue

[English](model-catalog.md) · [简体中文](model-catalog.zh-CN.md)

Murmwick accepts two OpenAI models for new requests. Saved messages keep the original provider and model labels. An unavailable browser preference falls back to a current selection.

| Model | Use | Reasoning |
| --- | --- | --- |
| [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) | Text, image input and optional web search | `low`, `medium`, `high`, `xhigh`, `max` |
| [GPT-Live-1.2](https://developers.openai.com/api/docs/models/gpt-live-1.2) | Live voice and optional camera input | Complex requests can be delegated to Astra |

The [Live session API](https://developers.openai.com/api/reference/resources/live/methods/create) manages delegation through `xhigh`. For Maximum, Murmwick handles a client delegation request by sending the conversation transcript to Astra with `reasoning.effort=max` and returning spoken-answer notes to Live. Delegation and web search can incur additional charges.

The catalogue excludes separate dictation, media generation, embedding and batch models. File generation uses the text answer. The browser validates complete file blocks and packages multi-file projects or requested archives as ZIP. Each deliverable is limited to 4 MiB and at most 48 text entries. Generated code is stored as data and is never run by the application.

Edit `research/official-models.json` and run `scripts/build-catalog.py` to regenerate the runtime catalogue. Server checks apply even when a caller bypasses the model picker. Tests with simulated provider responses verify request construction and handling. Availability and pricing depend on the user's OpenAI account. Keep credentials and personal information out of the catalogue.
