# Tomcat 11 代理和测试者凭据配置

[English](TOMCAT_PROXY_SECURITY.md) · [简体中文](TOMCAT_PROXY_SECURITY.zh-CN.md)

来源检查站， 11 十一月 2026。下面的变化仍然需要完整的
在正式写入之前，实际的入口、会话和失败接受。

安装的 `RemoteIpValve` 只信任回环反向代理。Nginx 黑色
覆盖 `X-Forwarded-For` 以及 `X-Real-IP` 与其实际客户端地址。该
valve 更改servlet 的远程地址; 将该重写地址视为
原始套接字对等机会错误地将每个公共请求分类为
国家不详。

`GeoCountry` 接受原始回路代理地址，或 Tomcat 的布尔值
`org.apache.tomcat.request.forwarded` 请求属性与 exactly 一起使用
匹配重写的远程/客户端 IP 地址。一个带有该名称的 HTTP 报头
没有提供容器属性。DNS 名称、地址列表、范围化 IPv 6 、
端口和不一致的来源失败关闭。现有国家和测试者
规则仍然有效 `RegionAccess` 以及 `SecurityFilter`.

配置 `MURMWICK_GEOIP_DB` 与当前的绝对可读路径
DB-IP 国家轻量级数据库。保留其归属。现有的11月
2026 数据库通过私有维护通道复制到两个
隔离主机，已知 US/CN/HK/MO/GB,未知地址和不受信任的对等机
通过了。这与通过 Nginx 的真正 HTTP 接受是分开的。

喜歡 `MURMWICK_TESTER_PASSWORD_FILE` 只保留凭据的路径。
文件必须是绝对的普通文件，而不是符号链接，由 root 或 root 拥有
服务用户，模式为 0600 或 0640。存储确切的现有凭据字节
添加一个新行。没有值或凭据摘要属于源，
文档、命令参数或日志。配置的无效/丢失文件
未能关闭； 并不会回到另一个凭据。历史
`MURMWICK_TESTER_PASSWORD` 当没有文件路径时，环境输入仍然兼容
已配置。

目前准备的隔离主机路径是:

- `/var/lib/codex-validation/app-config/security/tester-password`
- `/var/lib/codex-validation/app-config/security/dbip-country-lite.mmdb`
- `/var/lib/codex-validation/app-config/murmwick-security.json` (仅限路径)

目录是 root:tomcat 0750，两个数据文件是 root:tomcat 0640。
现有的测试者凭据被保留。主机用户可读性通过;
在最终服务命名空间和真正测试者验证内的可读性，
会话轮换、同行会话交付和无效仍然是接受工作。
受保护的原件保留在服务器之外。不要打印它
检查部署。

参考文献： [Tomcat 11.0.27 运行时属性](https://tomcat.apache.org/tomcat-11.0-doc/config/runtime-attributes.html),
[远程IP阀](https://tomcat.apache.org/tomcat-11.0-doc/api/org/apache/catalina/valves/RemoteIpValve.html),
以及 [确切的安装版本源](https://github.com/apache/tomcat/blob/11.0.27/java/org/apache/catalina/valves/RemoteIpValve.java).
