# 生成的图像接收和二进制读取(候选门 5 )

[English](provider-image-receipts.md) · [简体中文](provider-image-receipts.zh-CN.md)

这是候选协议。单元测试和合成提供程序流不会建立真正的两个服务器接受。正式写入保持关闭，直到匹配迁移、控制器、容量模型和 HTTP 故障测试通过。

本机映像生成请求会发出一个外部 HTTP 请求。他的 `parameters.n` 是从 1 到 4 的整数。每个解码的图像最多可以包含 12 MiB ( 12,582,912 字节 )。因此，四个图像可能包含 48 MiB 的解码图像数据。现有的文件批量限制仍然是 64 MiB。流式 JSON 解析器将编码的图像数据与 64 KiB JSON 信封分开绑定。该信封是一种响应协议绑定; 并不是额外的磁盘安全空间。没有提出第二个提供程序请求来检索缺失或不确定的结果。

图像分析器一次将一个 Base 64 字段解码为一个有界二进制值。它不保留完整的 Base 64 响应或包含这些字符串的 JSON 树。提供程序结果收据最多保留 32 MiB 的 JSON; 这些收据中的图像是小引用，而不是 Base 64 字符串。

## 账户配额和公布

帐户映像操作可以成为 `SENT`,其原始运行ID储备 `n * 12 MiB` 与普通上传使用的同一账户配额分类账。2,000,000,000 -byte 帐户限制包括该预留、现有文件和垃圾箱。重试同一请求不会再次预订。已知配额拒绝发生在外部发送之前。

创建文件库预留的同一受保护事务将提供程序的最大逻辑预留转移到确切的实际文件大小。配额 delta 和固定文件 ID 都一起提交。实际未来分配保留也在该交易中转让。提供程序在暂存文件内容之前存储并确认包含这些固定 ID 的小型结果配方。它仅在原始上传操作为同一帐户提交了相同的文件 ID 后才会发布最终收据。因此，通过在另一个 JVM 中查询原始提供程序操作，可以解决文件提交后的崩溃。它不会再次发送提供程序。

未知文件结果不会被视为创建备份副本的权限。帐户图片不会保留在未收费的提供商库中。已知的非保留端子故障使用 `COMPLETED_NO_RESULT`. 未知行动保留相关配额和实际储备。图书馆的回应暴露 `pendingImageGenerations` 与普通的待上传的文件一起显示，这样这些预订就可以看到。

## 客座出版物

客户端图像使用不可变加密 `PROVIDER_IMAGE` 有效载荷。在任何图像片段被阶段化之前，其固定计划、源哈希、MIME 类型、父发送和小结果计划都被插入到一个不可更改的父 Intent 中。每个块最多为 2 MiB。集合块变异约束为每个受保护事务 3 MiB; 这不声称绑定每个无关的 SQL 行映像。

所有来宾映像有效载荷和小结果必须完整并经过哈希验证，然后一个小事务才能发布整个收据。部分图像或结果保持操作 `SENT` 或 `UNKNOWN`,保留其实际保留，并且永远不再允许发货。状态恢复可以在确认丢失后发布完全阶段化的原始 Intent。单靠年龄并不能释放或删除它。

## JSON合約

一个完成的结果包含 `media` 使用以下形式之一的条目:

```json
{"type":"image","mime":"image/png","fileId":"<library-file-uuid>"}
```

```json
{"type":"image","mime":"image/png","mediaRef":{"operationId":"<provider-operation-uuid>","mediaId":"<immutable-image-uuid>","mimeType":"image/png"}}
```

没有图片 `url`, 基数 64 字符串或内部 `imageBytes` 该字段在持久 HTTP 结果中。现有提供商结果字段和已确认的 `operationId`, `operationState` 现有 `durability` 仍然存在。

## 读取一个图像

发送 `POST /api/provider-media` 与同样的信任 `Origin`, 会话cookie, `Content-Type: application/json` 以及 `X-Murmwick-Client: web` 用于提供程序结果查询。此端点使用现有的 Origin、区域和测试者保护; 它不会添加单独的 CSRF 令牌流。

```json
{"operationId":"<provider-operation-uuid>","ownerTab":"<current-tab-id>","expectedEmail":"<current-account-email-or-empty>","mediaId":"<fileId-or-mediaRef.mediaId>"}
```

请求限制为 16 KiB。成功的响应是一个图像，最多 12 MiB,具有以下标头:

- `Content-Type: image/png`, `image/jpeg` 或 `image/webp`;
- `Content-Length` 以及 `X-Content-SHA256` (小写十六进制 SHA- 256 ) ;
- `X-Murmwick-Operation-ID` 匹配原始操作;
- `X-Murmwick-Operation-State: COMPLETED`;
- `X-Four-Project-Durability: dual` 或 `single` 从此读取的实际确认;
- `Cache-Control: no-store` 以及 `X-Content-Type-Options: nosniff`.

来宾必须保留原始会话来宾身份和标签页所有者。随机映像或操作 UUID 不会重新创建该身份。一个帐户可以从另一个选项卡或在重新登录后读取其已保存的图书馆图像:当前活动帐户、实际图书馆所有权和原始完成的收据参考被检查; 原始的发货标签不需要用于此读取。此异常不授权重新发送或放松结果查询身份。

丢失、垃圾箱或删除的库映像返回 404 并且不再生成。未知或未发布的操作返回 409，不包含字节。身份更改会拒绝读取。客户端应按顺序读取映像，验证操作报头、MIME 和 SHA,并创建内存中 Blob URL。它只会保留原始的小引用，从不保留 Blob URL 或 Base 64 图像数据。响应错误不会退出原始提供程序操作 ID。

## 将来宾图像导入帐户

登录和注销更改会话 ID,但保留其服务器端宾客身份字符串。对于显式导入期间需要的直接读取，二进制读取请求可以设置 `guestImport: true`. 服务器还会验证当前活动帐户，并仅读取同一会话中已存在的上一个客户身份。它需要原始标签和已完成的源收据，不接受客户端提供的宾客身份，也不会续订过期的宾客。此例外仅在媒体端点上可用; 它从来不授权发货。

普通上传端点仍然限制在 4 MiB。使用现有的生成文件事务路径在服务器中导入大小为 12 MiB 的生成宾客机映像:

```json
{"action":"import","guestImport":true,"operationId":"<source-provider-uuid>","mediaId":"<source-image-uuid>","importOperationId":"<new-stable-import-uuid>","ownerTab":"<original-tab>","expectedEmail":"<current-account>"}
```

持久性 `importOperationId` 发送第一个请求之前。原始源操作 ID 保持不变。一个成功的 JSON 响应包含 `operationId`, `mediaId`, `importOperationId`, `state: "COMMITTED"`, `fileId`, `mime`, `size` 目前的确认 `durability`. 它也返回 `X-Murmwick-Import-Operation-ID`, `X-Murmwick-Import-State: COMMITTED` 以及 `X-Four-Project-Durability`. 相同导入 ID 下的更改源返回 409。

使用相同的请求 `action: "import-status"` 查询原始 ID。这个状态可以是 `ABSENT`, `RESERVED`, `CANCELLING`, `CANCELLED` 或 `COMMITTED`. 不确定的 HTTP 结果保留原始导入 ID。重试首先检查当前帐户的持久文件操作; 即使在 guest 过期后，已经提交的结果也可以重播。未完成的导入仍然需要其授权来源。过期不会取消或释放现有文件预留。配额或实际能力拒绝不算作完成的进口。

文件计划将帐户、不可更改的帐户生成、目标导入操作、原始源操作和媒体 ID 绑定到服务器生成的典型文件名中，并使用私有 HMAC。调用程序选择的普通文件名或从另一个目标操作中复制的文件名不能建立导入来源。内容、配额、固定目标 ID 和导入收据使用正常的经认证的文件预留和块发布路径。保留源宾客机映像，并且不发出提供程序请求。

确认导入后，保留包含小型帐户媒体引用 `fileId` 以及 `importOperationId`. 要在新登录后或在另一个标签页中读取它，请发送一个正常的二进制读取请求， `mediaId` 等于新的文件ID, `importOperationId` 等于导入 ID,并且 `operationId` 等于原始源提供程序操作。服务器验证当前帐户、其提交的导入计划、确切的源/文件绑定和实际库所有权。此读取不需要旧的宾客会话或标签。成功的二进制响应还包括 `X-Murmwick-Import-Operation-ID` 以及 `X-Murmwick-Import-State: COMMITTED`. 被删除或丢弃的导入文件返回 404。

## 堆承认

所有公共 HTTP 提供程序分发 (`run`, `chat`, `check`, `batch`) 、 提供程序操作查询、二进制映像读取和导入共享每个 Webapp JVM 的一个静态重任务插槽。它是在请求正文解析之前获取的。一个忙碌的请求接收 429 ，但没有新的声明， `SENT` 转换或配额收费，并且必须保留其原始客户端操作ID。插槽是释放在 `finally`,包括超时和断开的 SSE 响应。内部恢复检查不使用此插槽。这是当前 512 MiB Tomcat 堆的显式吞吐量限制; 它不会缩小图像、结果、文件或客户端有效载荷的边界。普通的宾客机和文件工作仍然分开，因此，整个组合工作负载仍然需要实际的服务器内存测试。
