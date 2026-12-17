# Murmwick 安静的释放 16 十一月(半天) 2026

[English](QUIET_SAVE_RELEASE_2026-11-16.md) · [简体中文](QUIET_SAVE_RELEASE_2026-11-16.zh-CN.md)

两个应用程序主机都在运行 Murmwick WAR SHA- 256 `40158c2c02c5b04987744ab50214a86a7ef4ff56b23432c35571922106d2a77f`, 安装为发布版 `9a8f242d-6c0b-4658-8372-79c322aa8d79` 从战争 `f21caef8b0f888358d2da00d90602945205d484ff9a5c6253d11dab00c506132`. 唯一改变的 WAR 条目是 `cloud.js`现有 `WEB-INF/classes/call-source/browser/cloud.js` 对应方，以及 `cloud.js` 缓存版本 `index.html`. 普通聊天保存不再显示工作区活动横幅; 繁忙的重试和失败仍然可见。其他应用 WAR 和服务器类保留。以前的WARs和安装收据保留在两个主机下 `/var/lib/codex-validation/quiet-save-release-9a8f242d-6c0b-4658-8372-79c322aa8d79`, 以及扩展前预映像。Server 2 的监视器和容量证明被反弹到新的 Murmwick WAR; 这并不代表新的能力测试。

静态备份 `29632aaa-89dc-4ef6-a330-cdf85cacf2e1` 用清单 SHA- 256 完成 `ae6fd6e90fbdc5b48230c9de1d8c8fc7d259c1ec3953f9af85e5210f2e5e65f0`. 孤立恢复 `6860e204-8bde-4482-80ee-86d6b9818d7e` 通过对照该清单，隔离的 MySQL 退出，拥有清理完成，生产数据目录身份不变。这不是空白主机重建或对授权和例程的完整测试。

两个节点都通过了本地应用程序入口检查和公共 HTTPS 检查，包括准确候选 `index.html` 以及 `cloud.js` 字节、服务器身份、已准备好群集运行状况以及 Vellrill、投资组合和财务入口。数据库和监视器在 Server 2 、 Server 1 、 MySQL 上保持活动，维护锁被释放。基于候选人的 JavaScript 测试通过了 84 或 84 ; 四个孤立安装程序模拟也通过了。部署后没有执行经身份验证的聊天或付费提供商请求。现有会话可能需要在重新启动后重新登录。
