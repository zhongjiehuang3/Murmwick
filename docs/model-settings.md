# Model settings

[English](model-settings.md) · [简体中文](model-settings.zh-CN.md)

The browser and server share per-model parameter definitions. The backend rejects unknown fields, out-of-range values and invalid conditional combinations. Omitted values use provider defaults.

The current provider, model, task, reasoning effort and web-search choice are remembered in browser-local preferences. Non-file model parameter fields are retained for a refresh in the same tab; switching the account, model or task resets those fields. These tab-local parameter values can include text or URLs and are not synchronized to the account. File inputs are not restored as model parameter settings. If browser storage is unavailable, a save error is shown when a setting is changed.

| Capability | Implemented controls |
| --- | --- |
| GPT-6.3 Astra | Low, Medium (default), High, Extra High and Maximum. Optional web search and model-specific output controls. |
| GPT-Live-1.2 | Voice, accent, web search and Astra delegation. Microphone access is required. Video is optional and opens the camera only on request. |

See the [current catalogue](model-catalog.md) for parameter values and Live delegation behavior. Browser labels are translated. The server validates the model ID, task and settings independently.
