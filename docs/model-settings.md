# Model settings

[English](model-settings.md) · [简体中文](model-settings.zh-CN.md)

The browser and server share per-model parameter definitions. The backend rejects unknown fields, out-of-range values and invalid conditional combinations. Omitted values use provider defaults.

With preference storage enabled, the browser remembers the provider, model, task, reasoning effort and web search choice. Other model parameters can include text or URLs. They survive a refresh in the same tab and stay local to that tab.

Changing the account, model or task resets these fields. File inputs are excluded from saved parameter settings. If browser storage is unavailable, changing a setting displays a save error.

| Model | Controls |
| --- | --- |
| GPT-6.3 Astra | Low (`low`), Medium (`medium`, default), High (`high`), Extra High (`xhigh`) and Maximum (`max`). Optional web search and model-specific output controls. |
| GPT-Live-1.2 | Voice, accent, web search and Astra delegation. Microphone access is required. Video is optional and opens the camera only on request. |

See the [current catalogue](model-catalog.md) for parameter values and Live delegation behavior. Browser labels are translated. The server validates the model ID, task and settings independently.
