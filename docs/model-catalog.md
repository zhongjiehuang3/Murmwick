# Web model catalogue

[English](model-catalog.md) · [简体中文](model-catalog.zh-CN.md)

The web workspace accepts the two OpenAI models below for new requests. Saved messages retain their original provider and model labels. If a saved model is unavailable, the browser falls back to a current selection.

| Model | Use | Reasoning |
| --- | --- | --- |
| [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) | Text, image input and optional web search | `low`, `medium`, `high`, `xhigh`, `max` |
| [GPT-Live-1.2](https://developers.openai.com/api/docs/models/gpt-live-1.2) | Live voice and optional camera input | Complex requests can be delegated to Astra |

The [Live session API](https://developers.openai.com/api/reference/resources/live/methods/create) manages delegation through `xhigh`. For Maximum, Murmwick handles a client delegation request by sending the conversation transcript to Astra with `reasoning.effort=max` and returning spoken-answer notes to Live. Delegation and web search can incur additional charges.

The catalogue excludes separate dictation, media generation, embedding and batch models. The browser creates files from complete text blocks in the reply. It packages multi-file projects and requested archives as ZIP files. Each deliverable is limited to 4 MiB and 48 text entries. Murmwick stores generated code as data and never executes it.

## Regenerate the catalogue

Edit [`research/official-models.json`](../research/official-models.json). From the repository root, run `python3 -B scripts/build-catalog.py` to generate `catalog.json` and `api-platforms.json` in [`src/main/resources/`](../src/main/resources/). Keep credentials and personal information out of these files.

The server validates requests independently of the model picker. Tests with simulated responses check request construction and handling. Availability and pricing depend on the user's OpenAI account.
