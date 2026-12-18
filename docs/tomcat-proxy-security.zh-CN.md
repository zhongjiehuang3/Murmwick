# Tomcat 11 反向代理与测试凭据

[English](tomcat-proxy-security.md) · [简体中文](tomcat-proxy-security.zh-CN.md)

本文记录 2026 年 11 月 11 日审核的配置。当时仍需完成实际入口、会话和故障场景的验收，才能开放生产写入。

## 客户端地址

已安装的 `RemoteIpValve` 只信任通过回环地址连接的反向代理。Nginx 必须用实际客户端地址覆盖 `X-Forwarded-For` 和 `X-Real-IP`。Tomcat 可能改写 Servlet 看到的远程地址。如果仅凭改写后的地址判断连接是否来自回环接口，就会把公网请求的来源国家误判为未知。

[`GeoCountry`](../src/main/java/com/murmwick/GeoCountry.java) 接受回环代理提供的有效客户端 IP。对于改写过的地址，Tomcat 必须将布尔请求属性 `org.apache.tomcat.request.forwarded` 设为 `true`，且改写后的远程地址必须与客户端 IP 一致。同名 HTTP 请求头无法设置该属性。DNS 名称、地址列表、带作用域的 IPv6 地址、端口和不一致的来源信息均无法通过校验。地区与测试人员访问规则由 [`RegionAccess`](../src/main/java/com/murmwick/RegionAccess.java) 和 [`SecurityFilter`](../src/main/java/com/murmwick/SecurityFilter.java) 执行。

将 `MURMWICK_GEOIP_DB` 设为可读的 DB-IP Country Lite 数据库绝对路径，并保留署名。两个隔离节点均通过私有维护通道接收了 2026 年 11 月版数据文件。已通过的检查覆盖 `US`、`CN`、`HK`、`MO` 和 `GB` 的已知地址、未知地址和不可信的连接来源。经 Nginx 访问的实际 HTTP 请求仍需单独验收。

## 测试凭据

将 `MURMWICK_TESTER_PASSWORD_FILE` 设为普通文件的绝对路径。文件须归 `root` 或服务用户所有，权限为 `0600` 或 `0640`，不可使用符号链接。原样保留凭据字节，末尾不添加换行。源码、文档、命令参数和日志中均不可写入凭据或其摘要。

配置的文件无效或缺失时，[`TesterCredential`](../src/main/java/com/murmwick/TesterCredential.java) 拒绝使用该凭据。只有未设置文件路径时，旧版环境变量 `MURMWICK_TESTER_PASSWORD` 才会生效。

## 隔离节点检查

隔离节点当时已准备好以下路径。

- `/var/lib/codex-validation/app-config/security/tester-password`
- `/var/lib/codex-validation/app-config/security/dbip-country-lite.mmdb`
- `/var/lib/codex-validation/app-config/murmwick-security.json`（仅存放路径）

安全目录的属主和属组为 `root:tomcat`，权限为 `0750`。两个数据文件的属主和属组均为 `root:tomcat`，权限为 `0640`。原凭据保持不变，受保护的原件保存在服务器之外。检查部署时请勿打印凭据。

主机用户读取检查已通过。当时尚未验证服务命名空间内的读取权限、实际测试人员登录、会话轮换、对端接收和会话失效。

## 参考资料

- [Tomcat 11.0.27 运行时属性](https://tomcat.apache.org/tomcat-11.0-doc/config/runtime-attributes.html)
- [`RemoteIpValve` 文档](https://tomcat.apache.org/tomcat-11.0-doc/api/org/apache/catalina/valves/RemoteIpValve.html)
- [Tomcat 11.0.27 源码](https://github.com/apache/tomcat/blob/11.0.27/java/org/apache/catalina/valves/RemoteIpValve.java)
