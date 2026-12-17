# Murmwick 映像和设置发布 — 15 十一月 2026

[English](IMAGES_AND_SETTINGS_RELEASE_2026-11-15.md) · [简体中文](IMAGES_AND_SETTINGS_RELEASE_2026-11-15.zh-CN.md)

两个应用程序主机都在运行 Murmwick WAR SHA- 256 `1aff7851af20abdfc1dfe4e9b0856a988c5d1ac32f170ba8ed67016be78ebeb5`, 安装在发布版下 `54abd16a-54f1-45c9-8c92-add583bef844`. 该中心是从以前部署的 `ca1a1a136f6502202c2aedc18279204a690ad7715404f47947363766c3066768` 战争。唯一的变化是六个浏览器文件和四个相应的浏览器调用源副本； 服务器类和其他 WAR 条目的内容字节相同。两台主机都保留以前的 WAR、安装收据和相关配置预映像 `/var/lib/codex-validation/murmwick-ui-preimages/54abd16a-54f1-45c9-8c92-add583bef844`; 扩展前的帮助程序将之前的扩展树保留在它们自己的私有运行目录中。Server 2 的容量证明和监视器在不改变容量阈值或声称新的容量测试的情况下回弹到新的 WAR。

安装前，在下面的位置创建了一个静态加密备份: `OneDrive root/Historical_Archives/Database_Backups/backup-b2f14da9-dfe4-4bf0-bc48-96e0d4e0da69`. 该表 SHA- 256 是 `5da3951446d84abad51da423cb882ebe935dabb678ff62add52b7122573fb65c`. 孤立恢复 `fddbcce4-1007-4d4e-9218-f6bbb1767d39` 通过了该清单，报告了孤立的 MySQL 退出，完成了所有权清理，并且保留了生产数据目录身份不变。此检查不会建立空白主机重构或验证所有授权和例程。

两台主机在启动后通过了所有四个本地应用准入。每个公共 HTTPS 入口都为六个经过审查的浏览器资产提供服务，并返回一个即时群集运行状况响应; Server 2 的监视器和容量绑定被检查，Server 1 的 MySQL 服务仍然被遮蔽。JavaScript套件通过了 180 测试。本地浏览器验证了之前报告的维基媒体图像加载，并且用户消息有一个标签。一个独立的生产客户端浏览器验证了所选模型和网页搜索设置是否能够在刷新后存活并恢复到原始选择。没有提出付费模型请求，也没有进行经过身份验证的重新启动后帐户测试。重新启动两个应用程序结束了现有的登录的浏览器会话; 用户必须再次登录才能查看帐户对话。
