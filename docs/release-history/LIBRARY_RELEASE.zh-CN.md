[English](LIBRARY_RELEASE.md) · [简体中文](LIBRARY_RELEASE.zh-CN.md)

> 历史发布记录。路径开始 `OneDrive root/` 相对于 `Zhongjie_Huang_s_Database` 文件夹中的 OneDrive。在对历史详情采取行动之前，验证当前设置和恢复材料。

> **当前恢复路径：** 原本的本地 `Server_Recovery_Work` 及其历史 OneDrive 档案已退役。使用新的 OneDrive `Recovery_Tools` 当地拘留地点 `SERVER_RECOVERY_ONEDRIVE_MIGRATION.md` (见第10段) `OneDrive root/Linux_Server_2026-11-21/SERVER_RECOVERY_ONEDRIVE_MIGRATION.md`); 下面的路径描述了历史版本。

# Murmwick 库和实时状态发布

上 14 十一月(半天) 2026 两个应用程序主机都收到相同的消息 Murmwick 战争，夏 -256 `e5e278eb4835055b29bbb9038fdab0ad4266e042ab570cb3e2d2519057215fba`. 未改变的服务器源类与先前部署的WAR字节相同； 服务器源代码是什么? `AtomicFileStorage`, `AtomicHttp`, `FileLibrary`, `FileStorage`, `WorkspaceMutationBudget`, `WorkspaceServlet`, 以及新的 `LibraryFolders`. 新的帐户作用域根级文件夹支持创建、重命名、删除空文件夹和移动活动文件。垃圾箱中的文件保留其位置; 包含垃圾文件的文件夹必须清空才能删除。浏览器资源仅为明确确认的已结束的实时中继收据添加库列表和自动调节。没有自动重新发送提供程序请求。

新的表格 `murmwick_accounts` 使用迁移 SHA- 256 应用 `baf50572cddc9296df6e62ce2edd22a38e99dfbe372e7e9e14c11e14d2976277` 一个停止写入窗口。现有的用户和文件数量保持不变，两个新表最初都是空的，并且检查了两个声明的外键。迁移意图和完成收据、以前的 WAR、以前的容量文件和暂存证据仍保留在每个主机的私有域中 `murmwick-ui-preimages/197bee3c-96da-4169-baaf-b3a9a09784d4`; 老的扩展树仍然保留在各自的 `preexpanded-war-preimages` 跑步 `4994867a-f649-477c-9b0b-c24326a7f6db` 以及 `5011075b-1f34-41ea-8dec-7122be1bb351`.

部署备份已写入 `OneDrive root/Historical_Archives/Database_Backups/History_Databases_Backup_2026-11-14_6b424044-bfea-4d5f-8cc6-726fdc52125a/Murmwick_Library_Deployment_677566b5-c689-45fc-8978-5286a11a4c78/Current_Production_Database`; 清单 SHA-256 `ef136d6245049f945c4155205c1c8c369b05c1f24a538f6473b13b0aee5da84f`. 它的四个加密组件哈希值和两个恢复密钥验证通过了。孤立恢复 `b97e9d14-4cd2-4d8b-8acd-6b57958e7b56` 对照该清单，其 MySQL 退出并清理了所有的临时文件，生产数据目录身份保持不变。它不会建立授权或例行行为、空白主机重构或远程 OneDrive 同步。较早的新备份和单独还原 `7318ad89-f6e5-4afc-ba06-3596dfc551e3` 还通过了。保留了以前的备份。

除了最大突变接收外，新文件夹操作还通过现有容量门接收一个有界的额外 8192 -byte 逻辑接收估计值。一个合成的Schema运行在实际 Server 2 MySQL 运行了精确的迁移和样本文件夹创建、重命名、移动和删除，包括 a 16 KiB 接收和最大长度名称; 观察到的物理可用空间最大减少量为 69,632 字节。暂时的综合模式已被移除。全球计数器和空间观测可能包括并行活动。H2 测试单独验证了容量不足会阻止文件夹的写入和接收，并且提交的重播不会重复它。这是有限的抽样，而不是全额配额或最坏情况保证。监视器保留其先前的阈值和历史文件生命周期证据，并记录新的有界文件夹证据，而不声称更改的协议类与先前的测试相同。能力证明 SHA- 256 `f35cc45b62b6bf32233ec29a44e075273bb7efc1fe1f0f774d26e3c734038c7d`.

完整的本地构建通过了 172 JavaScript 测试和 312 Java 测试，其中一个被跳过，然后是文件夹接收和收件重播的目标测试。两位主持人在开放参赛前通过了所有四个本地入场。他们的公共 Murmwick 页面和更改的浏览器资产提供了被审查的相同字节。重新启动后，现有浏览器已注销，因此在此版本中，未端到端执行经过身份验证的实时文件夹创建、跨设备同步和麦克风/提供程序行为。Server 1 MySQL 仍然是遮蔽的，Server 2 仍然是唯一的生产的MySQL,而且两个公共入口不提供自动故障转移。
