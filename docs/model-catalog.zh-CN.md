# 网页模型目录

[English](model-catalog.md) · [简体中文](model-catalog.zh-CN.md)

Murmwick 接受两个 OpenAI 模型作为新请求。保存的消息保留原始提供商和模型标签。不可用的浏览器首选项会返回到当前选择。

| 模型 | 使用 | 推理 |
| --- | --- | --- |
| [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) | 文本、图像输入和可选的网页搜索 | `low`, `medium`, `high`, `xhigh`, `max` |
| [GPT-Live-1.2](https://developers.openai.com/api/docs/models/gpt-live-1.2) | 语音对话和可选的实时摄像头输入 | 复杂请求可委托给 Astra |

[实时会话 API](https://developers.openai.com/api/reference/resources/live/methods/create) 支持最高至 `xhigh` 的托管委托。选择最高档时，Murmwick 将对话转写交给 Astra（`reasoning.effort=max`），并将答案要点返回给 Live。委托与联网搜索可能产生额外费用。

目录不包括单独听写、媒体生成、嵌入和批处理模型。文件生成使用文本答案。浏览器验证完整的文件块并将多文件项目或请求的存档打包为 ZIP。每个交付品限制为 4 MiB,最多 48 个文本条目。生成的代码存储为数据，并且从不由应用程序运行。

编辑 `research/official-models.json` 并且运行 `scripts/build-catalog.py` 重新生成运行时目录。即使调用程序绕过模型选择器，服务器检查也会应用。使用模拟提供程序响应进行测试，验证请求构建和处理。可用性和定价取决于用户的 OpenAI 帐户。将凭据和个人信息保存在目录之外。
