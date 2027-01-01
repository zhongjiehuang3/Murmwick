# Provider request status and recovery

[English](request-status.md) · [简体中文](request-status.zh-CN.md)

## Check the original request

The browser records an operation ID before dispatch and shows progress while the current tab is processing the request. If the connection drops or you reopen the page, check the retained receipt before authorizing another request. A separate request can incur another charge.

| Receipt state | What the browser can do |
| --- | --- |
| `ABSENT`, `CLAIMED` | Retry with the original ID if the original inputs are still available and the server checks pass. After a reload, an eligible text question can return to the composer only after an `ABSENT` check. Sending it requires a separate action. |
| `SENT`, `UNKNOWN` | Check the original result. The browser keeps any partial text and avoids an automatic resubmission. |
| `COMPLETED` | Recover an available reply in the original workspace. Keep the receipt until the workspace confirms the save. |
| `COMPLETED_NO_RESULT` | The operation ended without a retained result. The browser will not automatically repeat it. |

A signed-in user can read progress for the same account using the original operation and tab IDs. Only the original session can stop generation. Guest recovery requires the original tab and session.

See [browser request handling](../src/main/webapp/provider-operations.js) and [server receipt handling](../src/main/java/com/murmwick/ProviderOperations.java).

## Storage warnings

The documented production configuration uses one MySQL database on Server 2. A `single` durability receipt is expected. The interface hides the obsolete single-copy warning while retaining conversation data. Provider, storage and unresolved-request warnings remain visible. A database outage blocks database-dependent operations. There is no automatic database failover.

## Release scope

The browser status change left request deduplication, account ownership, provider dispatch, database durability, file storage and backup policy unchanged. That WAR retained the server classes and replaced the reviewed browser assets and their bundled `call-source` copies. Both application servers must serve the same release. The capacity monitor on Server 2 needs the new WAR's artifact hashes with its existing safety thresholds.
