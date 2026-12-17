[English](REQUEST_STATUS.md) · [简体中文](REQUEST_STATUS.zh-CN.md)

> 历史发布记录。路径开始 `OneDrive root/` 相对于 `Zhongjie_Huang_s_Database` 文件夹中的 OneDrive。在对历史详情采取行动之前，验证当前设置和恢复材料。

> **当前恢复路径：** 原本的本地 `Server_Recovery_Work` 及其历史 OneDrive 档案已退役。使用新的 OneDrive `Recovery_Tools` 当地拘留地点 `SERVER_RECOVERY_ONEDRIVE_MIGRATION.md` (见第10段) `OneDrive root/Linux_Server_2026-11-21/SERVER_RECOVERY_ONEDRIVE_MIGRATION.md`); 下面的路径描述了历史版本。

> 此历史请求状态说明中的 WAR 哈希值和数据库快照已被替换。请参阅 `RICH_TEXT_AND_PROFILE.md` 当前的工件和备份状态。

# Murmwick 请求状态:单个数据库

新发送的提供程序请求在处于进程中时是正常的。其 ID 保留在浏览器会话中，其服务器端操作记录仍受到保护。如果请求中断或结果未知，请在创建单独请求之前使用 original-result 操作，因为提供程序可能已经收到原始请求并对其开具了账单。观察到缺失或声称的请求只能通过应用程序的现有原始身份检查重试。不要删除未知收据以强制重试。

Server 2 是唯一的生产 MySQL 主机。此拓扑预期会出现单副本提供程序结果，并且不会显示旧的双数据库降级模式消息。真正的存储错误、提供商警告和未确认的结果仍然可见。

11月 14 日，已审查的更新已部署到两个应用服务器。部署的 `murmwick.war` SHA-256 是 `b062d6dd7fe6ff9e166a0e53b2077390d1ee95f53de572f1fec7d379edabf060`. 与以前生产的工件相比，只有五个与浏览器有关的 WAR 条目发生了变化； 服务器端类被保留。两个现有的 Server 2 容量证明参考被反弹到这个 WAR,而不改变安全阈值。两个节点都通过了当地应用程序接受检查； 部署后成功返回真正的 Murmwick 消息。

此文件夹中的全面加密配置存档是在此版本之前创建的，并包含了早期的 Server 2 监视器工件哈希值。当前数据库备份包括从两台主机捕获的更新的有限范围配置，包括当前监视器绑定。重建或回滚时，使用与实际部署的 WAR 和当前安全设置相匹配的容量证明; 不要简单地禁用或绕过监视器，以使不匹配的工件启动。存档配置是恢复参考，而不是清洁计算机重建的证明。此更新没有执行新的全机还原。

当前生产数据库快照是在 11 月 14 日 UTC 09:14 时捕获的，应用程序已停止。该文件的内容已通过两个恢复密钥进行了身份验证，其源摘要在整个捕获过程中保持稳定。此新快照尚未独立恢复; 上一个独立恢复验证的快照在本地 OneDrive 之外保留 `Documents/Server_Recovery_Work/Single_Database_Backup` 区域。不要将之前的还原测试视为新快照已被还原的证明。
