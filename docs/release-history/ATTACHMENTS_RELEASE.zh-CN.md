[English](ATTACHMENTS_RELEASE.md) · [简体中文](ATTACHMENTS_RELEASE.zh-CN.md)

> 历史发布记录。路径开始 `OneDrive root/` 相对于 `Zhongjie_Huang_s_Database` 文件夹中的 OneDrive。在对历史详情采取行动之前，验证当前设置和恢复材料。

> **当前恢复路径：** 原本的本地 `Server_Recovery_Work` 及其历史 OneDrive 档案已退役。使用新的 OneDrive `Recovery_Tools` 当地拘留地点 `SERVER_RECOVERY_ONEDRIVE_MIGRATION.md` (见第10段) `OneDrive root/Linux_Server_2026-11-21/SERVER_RECOVERY_ONEDRIVE_MIGRATION.md`); 下面的路径描述了历史版本。

> **14 11月现场声音和可视化发布:** 当前 Murmwick WAR、备份和验证记录在 [LIVE_RELEASE(单位:千美元)](LIVE_RELEASE.zh-CN.md). 这取代了以前的 Murmwick WAR 和下面的备份参考。

# Murmwick 附件发布和新恢复密钥

在14 11月2026 UTC大约19:40时，图像附件控制被移动到两个主机上的聊天编曲中。目前的 Murmwick WAR SHA- 256 是 `285fbf5fb8e5ab346679670112ed86c80cb8314d1370456d0fad51fc7bd9da5b`. 更新仅更改了五个浏览器资产和三个相应的浏览器调用源副本； 保留了以前部署的服务器类。以前的 WAR 和监视器配置预映像都保留在每个主机的私有域下 `murmwick-ui-preimages/9c73d9a9-11e8-4889-9116-81681fe57564` 目录。两个旧的扩展 Murmwick 树仍然保留在各自的位置 `preexpanded-war-preimages` 运行目录。Server 2 的监视器容量验证和配置绑定更新到新的 WAR,保留阈值; 通过了其认证的健康检查。

在部署之前，在停止应用程序堆栈的情况下创建了新备份，仅为此备份和未来的备份使用新生成的恢复密钥材料。没有找到以前的恢复密钥副本和保管文件。新密钥不会解密之前加密的备份或配置捕获; 保留这些存档，以防旧密钥被恢复。新密钥副本的所有者专用保管文件是 `~/Documents/Server_Recovery_Work/murmwick-release-9c73d9a9-11e8-4889-9116-81681fe57564/recovery-key-custody.json`. 两个密钥副本都在此 Mac 上，并且不提供独立设备或异地保护。永远不要暴露密钥字节或将其放入 OneDrive。

备份是什么? `OneDrive root/Historical_Archives/Database_Backups/History_Databases_Backup_2026-11-14_6b424044-bfea-4d5f-8cc6-726fdc52125a/Murmwick_Release_9c73d9a9-11e8-4889-9116-81681fe57564/Current_Production_Database`. 他的 `MANIFEST.json` SHA-256 是 `36f4b572ecaa4a7bf41f030c0358d671753b43758233a0d823e387b1e3f940f1`; 四个加密组件在新密钥副本和源内容下进行了身份验证，并且稳定。前一 `Current_Production_Database` 被留下来。备份工具是私下复制的，仅其目标位置发生了变化，以避免覆盖以前的备份。

孤立恢复运行 `54b5223c-43e8-4f4d-9d55-16dc3211fd3f` 返回 `PASS`, 匹配了这个准确的备份清单， 退出 isolated MySQL， 执行了所有权清理并保留了生产数据目录的身份。其私人完成收据是 `~/Documents/Server_Recovery_Work/Single_Database_Restore/restore-54b5223c-43e8-4f4d-9d55-16dc3211fd3f/completion.json`. 此结果并不证明例程、事件、触发器、授权或空白主机恢复。

所有四个本地应用程序的入场通过了两个主机之前，公众入场恢复。两个公共 Murmwick 主机通过 HTTPS 提供完全匹配的更新浏览器文件; 一个新的浏览器会话验证了加号按钮，图像选择和删除而不发送提供商请求。这些检查不构成经过身份验证的业务 CRUD、付费提供商测试、新容量基准或独立设备备份。

## 加密的离线密钥备份

新恢复密钥还在 `OneDrive root/Linux_Server_2026-11-21/Recovery_Key_Backup/recovery-key.encrypted.json`, 随着其恢复工具和说明。AES- 256 -GCM 密钥保护; 密码不存储在 OneDrive 中。写入的信封被解密并与内存中的本地密钥进行比较， OneDrive 文件提供程序报告了上传的三个文件。此密钥仅适用于上面的新备份，而不适用于旧的加密存档。所选密码在聊天中提供，并在其他地方重复使用; 当实际可行时，用一个独特的高熵密码替换它。切勿在此文档中包含密码或清晰文本密钥。
