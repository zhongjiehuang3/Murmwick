[English](NAMES_AND_DIRECTIONS_RELEASE.md) · [简体中文](NAMES_AND_DIRECTIONS_RELEASE.zh-CN.md)

> 历史发布记录。路径开始 `OneDrive root/` 相对于 `Zhongjie_Huang_s_Database` 文件夹中的 OneDrive。在对历史详情采取行动之前，验证当前设置和恢复材料。

# Murmwick 账号名称和模特类别发布

- 发行版本: f70dcdd8-642f-40d8-87db-47f6e0440a21
- 战争的沙-256: 6ecb56300a061f59ce2b0af4e45c45add4cc3a19ec7680703604c5e3529cfb31
- 数据库迁移: 015 _account_display_name.sql; SHA-256 26a2a0f5b26ad42c9682aef6cd22ee59bc5c8be8ad42b6a93e43826468acd9d8 2000年1月1日
- 更新两个现有账户的显示名称； 已选中现有帐户字段保持不变。
- 预先更改加密备份: OneDrive root/ Historical_Archives / Database_Backups /backup -f70dcdd8-642f-40d8-87db-47f6e0440a21。隔离还原验证 de0bc4d1-49bd-4f7e-bdf2-220a5669e835 通过。此检查不会建立数据库授权和例程的全空白主机重建或恢复。
- 先前的应用程序存档和迁移收据: /var/lib/codex-validation/murmwick-ui-preimages/ f70dcdd8-642f-40d8-87db-47f6e0440a21 在各自的主机上。
- 两个主机和所有四个应用程序实例都通过了入学检查。生产账户行和公共资产得到核实。
- 自动验证: 175 JavaScript 测试通过; 313 运行 Java 测试，其中一个被跳过。一个访客浏览器检查确认Claude只显示其可用的类别，而 OpenAI 显示其类别中的声音。经过身份验证的名称显示是在自动测试中验证的，而不是在已登录的生产浏览器会话中验证的。
