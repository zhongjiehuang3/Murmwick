# Murmwick

[English](README.md) · [简体中文](README.zh-CN.md)

> **当前部署**　两台应用服务器共用服务器 2 上的一套生产 MySQL。服务器 1 在本地提供静态资源，通过私有隧道将数据库密集型接口和实时请求转发至服务器 2 上的 Tomcat。应用和数据库均无自动故障切换。当前状态和恢复步骤见机主本地 OneDrive 中的 `Linux_Server_*/SERVER_CURRENT_STATE.md` 和 `Linux_Server_*/Recovery_Tools/README.md`。

Murmwick 首个预览版提供双语网页工作区和 Windows 桌面应用，支持 Windows 10 22H2 和 Windows 11。网页端使用 Java、原生 HTML、CSS、JavaScript 和 Tomcat 11。

[打开 Murmwick](https://murmwick.zhongjiehuang.com) · [作品集](https://www.zhongjiehuang.com/projects/murmwick/) · [模型目录](docs/model-catalog.zh-CN.md)

[下载 Windows x64 版](https://murmwick.zhongjiehuang.com/downloads/) · [桌面端源码与构建说明](desktop/README.zh-CN.md)

## 主要功能

- GPT-6.3 Astra 支持文本、图像理解和可选的网页搜索，提供五档推理强度。GPT-Live-1.2 支持语音对话，网页端可同时共享摄像头画面。连接前会检查麦克风权限，并可把复杂问题交给 Astra。切换到语音时，系统最多带入最近 16 条已完成的文本消息，总计不超过 6,000 个 UTF-8 字节。
- 可从已完成的对话直接下载生成的文本或 ZIP 文件。登录后，文件库也会保存一份。可从聊天或文件库把上传和生成的文件移到回收站。
- 可在回收站多选文件，确认后永久删除。删除对话时默认保留文件。若勾选同时将对话中的文件移到回收站，从文件库引用的文件仍会保留。
- 登录已有账户可保存对话、文件和加密的 API 密钥。当前不开放注册，访客可使用临时会话。
- 在个性化设置中开启账户记忆，可添加和更正偏好。后续对话可引用与问题相关的偏好和笔记。回复可显示提供给模型的笔记数量。自动提取和摘要可能产生 OpenAI 费用。
- 可预览并确认新头像，或恢复默认头像。账户菜单显示十分钟无操作超时的倒计时。打开菜单查看倒计时不会续期。

网页端仅接受上述两个 OpenAI 模型 ID。服务器拒绝其他模型、第三方网关和自定义接口地址。旧聊天和已有文件仍可访问。

用户需提供自己的 API 密钥。权限、地区限制、免费额度和费用由服务商决定。目录列出某个模型并不代表每个账户都能调用它或享有免费额度。

## 开始使用

1. 打开网站。默认显示英文，可在引导页或页头切换到中文。
2. 通过 OpenAI 密钥管理链接获取并输入自己的 API 密钥。
3. 检查连接并选择模型。可以折叠连接详情以留出更多工作空间。

Cookie 设置提供「仅必要」「全部接受」和「自定义」。允许保存偏好后，可跨访问记住语言、布局、聊天模式等选项。侧栏的 Cookie 设置可随时调整。

连接检查只请求官方模型列表，不会生成收费的文本或媒体。通过检查只说明密钥被接受，具体模型权限和余额仍需确认。网络错误或服务商不支持检查时可跳过。密钥无效时需重新填写。

## 通话中发文件

在网页语音或视频通话里，点 **发文件**，再点 **选择文件**。取消选择会保留通话。选好支持的文件后，通话结束，页面回到同一段对话的文字输入框。检查附件，编辑建议问题或已有草稿，点 **发送** 后材料才会交给 Astra。文字对话中也可以直接点 **文件**。

一次可选一个 PDF 或 UTF-8 TXT，或者最多 4 张 PNG、JPEG、WebP 图片，合计不超过 4 MiB。Word 文档请先另存为 PDF。文档只在附加时发给模型一次，后续如需重新核对原件，请再次附加。长对话保留原有聊天记录，发给模型的上下文从最近的消息中选取，以用户消息开始，最多 60 条、正文合计最多 90,000 个字符。

如果开摄像头后听不到声音，点 **恢复声音** 可在当前通话中恢复播放。如果仍听不到，请检查媒体音量和蓝牙输出。语音对答案的转述不会再覆盖已经显示的完整文字答案。

## 实时视频

点击波形按钮开始语音对话。允许麦克风权限后，点击「视频」向 OpenAI 共享摄像头画面。可以直接询问画面中的内容，细节较小时请把镜头移近。点击「关闭视频」可继续同一场语音对话。暂停麦克风时视频仍会共享。切到后台会关闭视频，结束通话会释放摄像头和麦克风。

点击预览右上角可展开画面。用加减按钮、双击、滚轮或双指捏合可在 1 倍至 4 倍之间缩放，拖动可移动画面。点击倍率可重置缩放，按 Esc 可恢复小窗。缩放只影响本地预览，需要让模型看清细节时请把镜头移近。

Live 把问题交给 Astra 处理时会显示「正在思考…」。收到最终答案后，聊天区会立即显示文字。如果托管推理完成后双方都没继续说话，系统会在同一通话中补发一次播报提示，不重复提交推理请求。识别歌曲或物品取决于可用线索，模型无法确定时可补充歌词或展示更清晰的画面。

[WebRTC 连接](https://developers.openai.com/api/docs/guides/voice-webrtc?api=live#share-video) 将音视频直接传给 OpenAI。本站服务器负责交换 SDP，通过控制连接接收转写、处理委托并确认会话结束。摄像头默认关闭。若浏览器缺少 H.264 或无法收集连接地址，会在发起计费请求前使用纯语音 WebSocket。请求发出后不会自动重试。视频按分钟计费，费率高于纯语音。模型会对画面采样，可能漏掉短暂变化。停止共享后，之前的画面仍可能留在本次会话上下文中。Murmwick 保存对话文字，不录制摄像头视频。

## 隐私与调用源码

API 请求及实时会话信令的路径为 **浏览器 → 本站 Java 服务 → 所选服务商的官方 API**。服务端仅允许访问明确列出的目标，并禁止上游重定向。

访客对话、附件和密钥会加密保存到共享 SQL 存储，关联当前服务器会话和浏览器标签页，以便刷新后恢复。Tomcat 仅复制不可变的随机访客标识。SQL 层协调并发更新、暂存、幂等结果和全局容量。连续十分钟无操作后访问权过期，关闭标签页不会立即清除加密记录和操作回执。仍有效的 Tomcat 会话可以显式续期并保留待处理操作。浏览器保存标签页标识和偏好。必要 Cookie 用于会话与登录。系统会迁移用户曾同意保存的本地历史。访客数据和账户数据保持独立，用户可主动导入。

登录用户可保存对话和文件，服务商密钥存入加密保管库。服务器需使用私有数据库配置和保管库密钥才能读取。每个账户的文件库上限为 2 GB（2,000,000,000 字节），包括回收站和在途预留。每次上传或下载生成文件的上限为 4 MiB。历史图片预留另有 12 MiB 上限。页面按工作区接口返回的实际配额显示。

模型、搜索、批处理和实时请求都有持久化的 UUID。对外发送前需要确认 CLAIMED 和 SENT 回执。SENT 或 UNKNOWN 状态须先查询，避免自动重复发送。结果在限额内加密保存，保留期间可由原用户恢复。浏览器会保留原 UUID，直到页面上的结果另行存入账户或访客工作区并收到确认。实时音频中断后不会重播。服务商仍可能重复计费。机主在本机保存恢复副本时，应同时保管服务商回执、数据库和加密配置。

源码查看器展示 31 个实际使用的 Java 和 JavaScript 文件及其 SHA-256 指纹。Maven 将原文件打包到 `WEB-INF/classes/call-source/`。`GET /api/source` 列出文件，`GET /api/source?file=server/ModelGateway.java` 读取允许访问的文件。接口无法读取任意服务器文件、环境变量或凭据。

## 构建和测试

在仓库根目录使用 JDK 17 或更高版本、Python 3、Maven 3.9 或更高版本和 Node.js 20 或更高版本。脚本也可使用本机的 PyCharm JBR 和仓库自带的 Maven。

```sh
./scripts/build.sh
```

脚本从[模型目录源文件](research/official-models.json)生成运行时目录，运行 JavaScript 和 Java 测试，构建 `target/murmwick.war`，再核对包内的浏览器脚本和内嵌源码。JavaScript 测试结果显示在终端，Java 测试报告保存在 `target/surefire-reports/`。

单独运行 `python3 -B scripts/check-war.py` 可核验现有 WAR，也可传入其他 WAR 路径。桌面端的可移植测试可在 `desktop/` 下运行 `dotnet test Murmwick.Tests/Murmwick.Tests.csproj -c Release`。SDK 版本见 [`global.json`](desktop/global.json)，Windows 打包步骤见[桌面端说明](desktop/README.zh-CN.md)。

使用 Playwright 和支持 H.264 的 Chromium 运行 `node scripts/verify-live-video.cjs`，可通过 `CHROMIUM` 指定浏览器路径。测试使用模拟设备和本机对端。若浏览器禁用 UDP，可加 `--simulate-channel` 验证控件、SDP 和预览，此模式不验证对端收到视频帧。

## 部署与事务

在两台机器上检查 Tomcat 的 `conf/Catalina/localhost/murmwick.xml`。当前 `docBase` 为 `/var/lib/application-cluster/app-config/brand-apps/murmwick`。逐项比较候选 WAR 与生效目录，保留单独管理的下载内容。更新前端时，还需核对实际提供的脚本与 `WEB-INF/classes/call-source/browser/` 下的副本。通过各自的 HTTPS 入口核对 `/api/source` 发布的指纹和 `/api/server` 的服务器编号。

替换文件前，在构建机计算候选 WAR 的 SHA-256。使用有权读取监控配置的账户，在服务器 2 上传入候选摘要进行预检。

```sh
python3 -B scripts/check-release.py --candidate-sha256 "$CANDIDATE_SHA256"
```

只改翻译也会改变整包摘要。新摘要须在安装前完成发布审查。逐项核对 WAR 和实际应用目录的差异，确认所有容量依赖保持一致后，才可沿用原有实测依据。容量相关组件有变更时须重新验证。上线后在**每台主机**执行 `python3 -B scripts/check-release.py` 并比较输出的 WAR 摘要。此检查覆盖本机准入和 Murmwick、Sumbrim、UCost 及个人网站的 HTTPS 接口。仅检查首页或 `/api/health` 可能漏掉准入失败。

服务器 2 上的容量监控会校验 `/var/lib/tomcat/webapps/murmwick.war` 和生效目录中的受保护类。安装前逐项核对 `capacityArtifacts`。一处摘要不匹配就可能阻断两台主机的请求。源码和接口约定未变时保留已验证的二进制文件。部署或恢复后复核两台主机的准入状态与线上源码指纹。

服务器 1 保留本地 Tomcat、受限数据库隧道和 JDBC TLS 身份验证。仅针对 Murmwick，`/etc/portfolio-apex/murmwick-transfer.inc` 将认证、工作区、访客、服务商、实时和桌面接口请求经 `murmwick-db-local.service`（本机端口 18882）送至服务器 2 的本地 Tomcat，使 SQL 可在 MySQL 所在主机执行。静态资源、节点身份和健康检查仍由本机处理。转发路径依赖隧道和服务器 2。发布后应从两个入口分别测试已登录工作区的读取。恢复路由时，先恢复原有 Murmwick 配置片段，检查并重载 Nginx，再停止附加隧道。原数据库隧道仍须保留。

共享数据库保存文件内容、元数据、回收站、配额预留和操作状态。原子事务、共享事务锁、不可变的身份代次和操作 UUID 用于控制并发。结果不明时保留原操作 ID，重试前先查询状态。每个 JVM 最多使用四个物理连接，预编译语句缓存上限为 64 条。

访客准入统计尚未过期的会话，已续期的会话重新活跃后也计入。过期使用量不计入活跃访客配额，仍计入存储台账和磁盘预留。已完成的服务商回执可继续查询。待处理请求上限只统计已领取、已发送或尚未确认的请求。

每个账户的 2,000,000,000 字节配额包括回收站和待处理预留。容量检查要求磁盘保留至少 4,000,000,000 字节。具有特权的系统操作可能动用预留空间。磁盘不足时，未达到个人配额也可能无法上传。尚未通过实际写满磁盘验证两个账户同时接近配额的情况。

详见[存储与恢复](docs/distributed-storage.zh-CN.md)和机主本地 OneDrive 中的 `Linux_Server_*/SERVER_CURRENT_STATE.md`、`Linux_Server_*/Recovery_Tools/README.md`。妥善保存数据库配置、保管库密钥、TLS 材料、身份与会话状态及验证过的本地恢复副本。凭据不得写入源码和发布包。

### 地区访问验证

验证表单默认显示英文。选择「中文」可切换提示和错误说明。切换不需要 JavaScript，也不会清空已输入的内容。

服务器使用 DB-IP Country Lite 判断访问者 IP 的地区。地区为 CN、HK、MO 或无法确定时，须输入测试人员密码。密码在服务器上验证，授权只对当前 Tomcat 会话有效。密码不得出现在源码、WAR 或 Nginx 访问日志中。

入口配置决定哪些客户端 IP 信息可信。应用使用独立配置的地区数据库，文件原子替换后会重新加载。IP 定位可能受 VPN 或代理影响。

验证凭据保存在受保护的服务器配置中。若地区数据库不可读，网站要求验证。若未配置密码，受限地区或未知地区的请求会收到 HTTP 503。网站及验证页均标明 DB-IP Country Lite 数据来源。

健康检查使用 `GET /api/health`。`POST /api/run`、`POST /api/batch` 和 `POST /api/check` 需要 `X-Murmwick-Client: web`。可用 `MURMWICK_PUBLIC_ORIGIN` 设置允许的站点来源，不能借此添加第三方 API 目标。

## 仓库内容

参阅[模型目录审核说明](docs/flagship-model-review.zh-CN.md)和 [Tomcat 反向代理安全说明](docs/tomcat-proxy-security.zh-CN.md)。

| 路径 | 用途 |
| --- | --- |
| `src/main/java/com/murmwick/` | Servlet、服务商协议、流式响应、媒体、批处理、实时语音、参数验证和源码访问 |
| `src/main/webapp/` | 双语界面、样式和浏览器交互 |
| `src/main/resources/` | 自动生成的目录和官方平台链接 |
| `src/test/` | Java 和 JavaScript 回归测试 |
| `research/official-models.json` | 可复现的模型目录、逐模型设置和参考资料 |
| `scripts/` | 目录生成、构建和部署 |
| `deploy/` | Nginx 和证书续期配置 |
| `docs/` | 当前目录、设置和验证说明 |
| `.tools/` | Maven 发行包和第三方声明 |
| `desktop/` | Windows 桌面应用、后台进程和安装工具 |
| `target/murmwick.war` | 当前网页工作区的发布包 |

仓库包括构建工具、最新 WAR 和中英文文档。临时构建产物、操作系统元数据、日志和私有环境配置不进入仓库。

### 文件存储与恢复

账户文件及其元数据保存在共享 MySQL 中。配额包含回收站和待处理预留。状态不明的操作在确认或完成核对之前保留原 ID 和预留。机主在本机备份时需同时保管数据、操作回执及必要的加密密钥。验证过的加密副本只能恢复到对应时间点。

### 部署身份与浏览器来源

私有配置 `/var/lib/codex-validation/app-config/murmwick.properties` 接受 `server.id=1` 或 `server.id=2`。`public.origins` 可填写一至两个精确的 HTTP(S) 来源，以逗号分隔，末尾不加斜杠和路径。`GET api/server` 仅返回数字编号并禁止缓存。身份配置缺失或无效时返回 503。HTTP 操作与 WebSocket 握手共用同一份来源白名单。环境变量 `MURMWICK_SERVER_ID` 和 `MURMWICK_PUBLIC_ORIGINS` 可覆盖对应配置，原来的单一来源设置仍受支持。

文件列表按 `page` 和 `pageSize` 分页，每页最多 100 条。响应包含 `page`、`pageSize`、`total`、`hasNext` 及整个账户的 `used` 和 `quota` 字节数，含回收站和持久预留。待上传文件有独立的分页列表和取消按钮。

## 标识符复用

[标识符复用规则](docs/identifier-reuse.zh-CN.md)列出了可安全复用的数字 ID、事务和代次要求，以及禁止回收的标识符。

[GeoNames 城市索引及更新方法](docs/geonames.zh-CN.txt)
