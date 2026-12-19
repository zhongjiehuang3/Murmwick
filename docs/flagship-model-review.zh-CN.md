# 当前模型选择

[English](flagship-model-review.md) · [简体中文](flagship-model-review.zh-CN.md)

网页工作区使用 GPT-6.3 Astra 处理文字和图片，使用 GPT-Live-1.2 处理语音和可选的实时摄像头画面。任务按所选模型执行。两项服务的接入方式见[模型目录](model-catalog.zh-CN.md)。

每个模型的记录都附有提供商文档链接。价格和限额可能变化。当前目录已移除 xAI 集成。本地测试使用模拟服务，无法核实付费服务可用性、账户权限、地区限制或生产环境的实际行为。

编辑经审核的[模型数据](../research/official-models.json)后，运行 `python3 -B scripts/build-catalog.py` 生成运行时目录。两个文件都不得包含凭据或用户数据。
