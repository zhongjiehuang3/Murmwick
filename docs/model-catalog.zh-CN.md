# 网页模型目录

[English](model-catalog.md) · [简体中文](model-catalog.zh-CN.md)

网页工作区的新请求可使用下列两个 OpenAI 模型。已保存的消息保留原服务商和模型标签。如果偏好设置中的模型不可用，浏览器会回退到当前可选的模型。

| 模型 | 用途 | 推理 |
| --- | --- | --- |
| [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) | 文本、图片输入和可选的联网搜索 | `low`、`medium`、`high`、`xhigh`、`max` |
| [GPT-Live-1.2](https://developers.openai.com/api/docs/models/gpt-live-1.2) | 语音对话和可选的实时摄像头输入 | 复杂请求可委托给 Astra |

[实时会话 API](https://developers.openai.com/api/reference/resources/live/methods/create) 支持最高至 `xhigh` 的托管委托。选择最高档时，Murmwick 会把对话转写文本交给 Astra（`reasoning.effort=max`），再将回答要点返回给 Live。委托与联网搜索可能产生额外费用。

目录不包含独立的听写、媒体生成、嵌入或批处理模型。浏览器校验回复中的完整文本块并生成文件。多文件项目或用户要求的压缩包会打包为 ZIP。每份交付物最大 4 MiB，最多包含 48 个文本条目。应用仅将生成的代码作为数据保存，不执行这些代码。

## 重新生成目录

编辑 [`research/official-models.json`](../research/official-models.json)，再从仓库根目录运行 `python3 -B scripts/build-catalog.py`。脚本会在 [`src/main/resources/`](../src/main/resources/) 下生成 `catalog.json` 和 `api-platforms.json`。请勿在这些文件中写入凭据或个人信息。

服务器会独立校验请求。本地测试使用模拟响应，验证请求的构造和处理。实际可用性和价格取决于用户的 OpenAI 账户。
