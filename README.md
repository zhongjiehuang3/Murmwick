# Murmwick

[English](README.md) · [简体中文](README.zh-CN.md)

Murmwick's first preview combines a bilingual web workspace with a native desktop app for Windows 10 version 22H2 and Windows 11. The web workspace uses Java, plain HTML/CSS/JavaScript, and Tomcat 11.

[Open Murmwick](https://murmwick.zhongjiehuang.com) · [Portfolio](https://www.zhongjiehuang.com/projects/murmwick/) · [Model catalogue](docs/model-catalog.md)

[Download Murmwick for Windows x64](https://murmwick.zhongjiehuang.com/downloads/) · [Desktop source and build instructions](desktop/README.md)

For local development, see [Build and test](#build-and-test) and the [repository layout](#repository-contents).

## What you can do

- For a lookup, ask for thorough checks and get the conclusion, key uncertainty and primary links first. Ask for a detailed explanation or an itemized comparison to expand the answer. Links repeated from the answer are grouped below it.
- Use GPT-6.3 Astra for text, image understanding and optional web search, with five reasoning levels. Use GPT-Live-1.2 for voice with optional live camera sharing in the web workspace. Live checks microphone access before connecting and can delegate complex questions to Astra. A call starts with up to 16 entries and 6,000 UTF-8 bytes of text, including any saved preferences and earlier camera descriptions.
- Download a generated text file or ZIP directly from a completed chat. Signed-in users also get a library copy. Uploads and generated files can be moved to trash from a chat or the library.
- Select several files in Trash for one confirmed permanent deletion. Deleting a chat leaves files in place unless you check the option to move its uploads and generated files to trash. Newly linked files already borrowed from the library are excluded.
- Sign in to an existing account to save conversations, files and encrypted API keys. Registration is closed. Guests have temporary sessions.
- Enable account memory in Personalization to add or correct preferences. Future chats and calls can use saved preferences and notes that match the current question. A reply can show how many notes were supplied to the model. Automatic extraction and summaries can incur OpenAI charges.
- Preview and confirm a profile photo or a reset to the default avatar. New sign-ins expire after ten minutes of inactivity. Checking the timer leaves the deadline unchanged.
- In **Settings → Login sessions**, choose **No idle timeout** for this sign-in on a trusted device. Review active browsers and up to eight recently ended sessions, or sign out a device. Each account can keep up to 16 untimed sessions. A persistent, secure, HTTP-only cookie lets the same browser profile restore this sign-in after a browser or computer restart, application reload or server change. Murmwick renews its 400-day lifetime during use. Browser policies can shorten it. Signing out or revoking the sign-in invalidates the cookie. Clearing site data or closing a private window also prevents restoration. Password changes sign out other devices. The default ten-minute idle timeout still applies to ordinary sign-ins.

The web catalogue accepts the two listed OpenAI model IDs. The server rejects unsupported models, third-party gateways and custom endpoint URLs. Old chat records and existing files remain accessible.

The web keyring accepts only OpenAI keys. Login and the operator migration import only legacy OpenAI entries. Search uses the OpenAI Responses API directly.

Every current integration requires the user's own provider API key. Account access, regional availability, free credits and billing are controlled by the provider. A catalogue entry does not guarantee that every account can call it or that every model is covered.

## Getting started

1. Open the website. English is the default; switch to Chinese in the guide or page header.
2. Follow the OpenAI key-management link and enter your own API key.
3. Check the connection and select a model. Connection details can stay collapsed while the main workspace remains focused on use.

The Cookie settings banner offers Necessary only, Accept all, and Customize. Enable optional preferences to remember the language, layout, chat mode and other settings across visits. You can change that choice from Cookie settings in the sidebar. An unavailable saved model falls back to a current selection.

The connection check only requests the official model list; it does not generate paid text or media. Acceptance of a key does not establish model entitlement or sufficient balance. Network or unsupported-check responses can be skipped; invalid-key responses require a corrected key.

## From a call to a file

In a web voice or video call, tap **Attach file**, then **Choose files**. Cancelling the picker keeps the call open. Selecting a supported file ends the call and opens the text composer in the same conversation. Review the attachment and edit the suggested question or your existing draft. Tap **Send** to share the material with Astra. You can also use **File** directly in text chat.

Paste images into the composer with **⌘V** (**Ctrl+V** on Windows or Linux), drag files from Finder, or choose **File**. Add any nonempty file up to 500 MB (500,000,000 bytes). Each message can include up to 64 attachments, including up to 20 images. Select **×** to remove one. Pasting more than 5,000 characters or overflowing the normal 30,000-character field creates a TXT attachment. Select **Insert into message** to edit it. Text over 30,000 characters is sent as a TXT attachment.

Model input copies share a 4 MiB budget. The browser can resize images, send an excerpt of UTF-8 text, and include PDF, DOCX, XLSX and PPTX documents that fit. The model receives only the name and size of other files and documents outside that budget. Documents go to the model only on the turn you attach them to. Attach them again if a later question needs the original. For long conversations the transcript stays in the chat. The model receives the newest turns that fit 60 messages and 90,000 text characters, starting with a user message.

Select a picture in the composer or above a sent message for a larger view. Use the arrows, left and right keys, thumbnail strip or a swipe to browse that draft or message’s pictures. Press Escape or select the close button to return without changing the draft. When reopening a chat, select **Load image** to fetch a large original on demand.

On a Mac trackpad, swipe left or right with two fingers over the picture at 100% to change photos. Pinch to zoom in, then slide two fingers in any direction to pan. At the edges the picture stops moving and stays selected. Click the percentage to return to 100% and swipe between photos again.

You can also pinch on a touchscreen or turn the mouse wheel to zoom between 100% and 800% of the fitted view. Drag to pan or double-click to toggle between 100% and 200%. Each new picture opens at 100%.

If sound stops after opening the camera, tap **Restore sound**. This resumes playback in the current call. Check media volume and Bluetooth output if you still cannot hear. A spoken paraphrase no longer replaces the complete written answer.

## Follow-up questions in calls

After stopping video, ask about what you showed earlier. Murmwick can bring back up to three relevant quotes from the same chat, including quantities and corrections. It marks transcript messages associated with the camera so they can be found after a long discussion or when you return to the same chat. This also works when you switch languages. The app saves no extra frames. A detail that was never described may be unavailable.

Under **Personalization**, **Memory** lets a new call use saved account notes and find matching notes as the topic changes. Spoken requests to remember something require a click to confirm the transcript. Short typed descriptions of recurring habits can be classified even when the topic comes first. Saved name, language and response-length corrections replace the previous value. A web result shown under pages consulted is separate from a direct citation. **Library search** lets the model receive brief excerpts from up to two relevant active UTF-8 text files per question. It checks up to three candidates from the first 40 files, each up to 128 KiB. Retrieval can time out. Attach a PDF through the chat composer to discuss it. Turn off Library search to stop new lookups. Restart the call to start with a fresh context after changing settings.

Voice defaults to British English. A per-question safety refusal leaves the call open when the provider allows it. The relay sends transport keepalives and ends unattended calls after 30 minutes without dialogue. Only user input and detected speech refresh a timed sign-in. A provider closure or lost authorisation still ends the call. Reconnect manually to avoid automatic rebilling.

## Live camera

Start voice from the waveform button. Allow the microphone, then select **Video** to share your camera with OpenAI. Ask about something in the preview and move closer for fine details. **Stop video** keeps voice and the same conversation running. Pausing the microphone leaves video on. Hiding the page stops video. Ending the call releases both devices.

Expand the preview to see a larger view. Use the zoom buttons, double-click, scroll or pinch to zoom from 1× to 4×. Drag to pan. Select the magnification to reset it or press Escape to restore the compact view. These controls affect your preview only. Move the camera closer to show the model a detail.

Web citations are listed once per URL below the answer. Inline Markdown links stay intact. For short conversational questions the web app asks for a concise response using the model’s verbosity setting. The selected reasoning effort stays the same. A point-by-point follow-up asks for evidence and limitations for each point. Explicit length, report, code and visual requests keep their requested format. When comparing providers, check that each cited source covers the claim, region and billing period. For judgments, Murmwick asks the model to keep the comparison consistent, weigh counterevidence and state uncertainty. When a call starts after a long reply, the history keeps the opening and closing passages to leave room for the question.

**Thinking…** appears while Live delegates a request to Astra. The chat shows the final answer and its sources together. In older chats, select **Show earlier voice transcript** to see the original spoken preview. Stored messages remain unchanged. If neither participant continues speaking after a hosted answer, Murmwick sends one spoken update in the same session. It does not resubmit the question. Song and object identification depend on the available clues. Try sharing a lyric or a clearer view if the model is unsure.

The [WebRTC connection](https://developers.openai.com/api/docs/guides/voice-webrtc?api=live#share-video) carries audio and video directly to OpenAI. The server exchanges SDP and attaches a control socket for transcripts, delegation and session closure. The camera starts off. If the browser lacks H.264 or cannot gather connection candidates, Murmwick uses the audio-only WebSocket before dispatch. No automatic retry follows a billable attempt. Video has a higher per-minute rate. The model samples frames and can miss brief changes. Earlier frames can remain in the session after sharing stops. Murmwick saves conversation text without recording the camera stream.

## Privacy and inspectable calls

The request path for API calls and Live signaling is **browser → this site's Java service → the selected provider's official API**. An explicit destination allowlist is used and upstream redirects are disabled.

Guest conversations, bounded attachment copies and provider keys are encrypted in the shared SQL guest store and associated with the current server session and browser tab, so they can be restored on refresh. Large or unsupported originals are available only on the current page. Keep a local copy before refreshing. Tomcat replicates only an immutable random guest identity, while the shared SQL gate protects concurrent updates, staging, idempotent results and global capacity. Access expires after ten minutes of inactivity; encrypted rows and operation receipts remain until explicit maintenance and are not physically erased when a tab closes. A still-valid Tomcat session can explicitly renew its guest lease without discarding pending operations. The tab identifier and preferences are stored in the browser. Necessary cookies support sessions and sign-in. Legacy opt-in local chat history is migrated when present. Guest data is separate from account data unless the user chooses to import it.

Signed-in accounts can save conversations and files in the account workspace and store provider keys in an encrypted vault. The server needs its private database configuration and vault key to access this data. File-library limits are 2 GB (2,000,000,000 bytes) per account, including trash and in-flight reservations, and 500 MB per uploaded file. Files larger than 4 MiB use 2 MiB chunks and SHA-256 verification on upload and download. Generated chat downloads retain a 4 MiB limit. Historical image reservations have their own 12 MiB limit. The account quota returned by the workspace API drives the library display.

Every model/search/batch/realtime intent now carries a durable request UUID. Confirmed CLAIMED and SENT receipts precede external dispatch; SENT/UNKNOWN are queried rather than automatically replayed. Results are encrypted, bounded and recoverable by the same owner when retained. A browser keeps the original UUID until its displayed result is separately saved with account/guest durability confirmation. Realtime audio remains a live stream and is not replayed after a crash. This is not an exactly-once billing guarantee from a provider. Keep provider receipts, database contents and encryption configuration together in the owner’s protected off-server recovery copy.

The source viewer exposes 33 actual Java and JavaScript files with SHA-256 fingerprints. Maven bundles the current files unchanged under `WEB-INF/classes/call-source/`. `GET /api/source` lists them; `GET /api/source?file=server/ModelGateway.java` reads an allowlisted file. The endpoint does not read arbitrary server files, environment variables or credentials.

## Build and test

### Web workspace

Run the web build from the repository root with JDK 17+, Python 3, Maven 3.9+ and Node.js 20+. The script can also use a local PyCharm JBR and the bundled Maven distribution.

```sh
./scripts/build.sh
```

The script builds the runtime catalogue from the [reviewed model data](research/official-models.json), runs the JavaScript and Java tests, builds `target/murmwick.war` and compares the packaged browser scripts and embedded sources with the checkout. JavaScript results appear in the terminal. Java reports are in `target/surefire-reports/`.

Run `python3 -B scripts/check-war.py` to check an existing WAR. An optional argument selects another archive.

### Windows desktop

For the portable desktop tests, run `dotnet test Murmwick.Tests/Murmwick.Tests.csproj -c Release` from `desktop/` using the SDK in [`global.json`](desktop/global.json). See the [desktop guide](desktop/README.md) for Windows packaging.

### Browser checks

For a local media test with Playwright and an H.264-capable Chromium, run `node scripts/verify-live-video.cjs`. Set `CHROMIUM` to an installed executable if needed. The test uses synthetic devices and local peers. On a browser that blocks UDP, `--simulate-channel` checks the controls, SDP and preview without verifying remote frame delivery.

Run `node scripts/verify-chat-attachments.cjs` to check paste, drag and drop, removal, text expansion, attachment limits, and photo navigation, zoom and panning before and after sending. Add `--full-size` to hash and send a 500 MB test file in chunks to a simulated endpoint in the browser. The test uses no paid model calls.

## Deployment and transactions

> **Current deployment.** Frankfurt (1), London (2) and Tokyo (4) share one production MySQL instance in London. Server 1 serves its own site assets and sends the database-intensive API and Live requests through a private tunnel to Tomcat on Server 2. There is no automatic application or database failover. See local OneDrive `Linux_Server_*/SERVER_CURRENT_STATE.md` for current server state and `Linux_Server_*/Recovery_Tools/README.md` for recovery operations.

On production hosts 1, 2 and 4, inspect Tomcat's `conf/Catalina/localhost/murmwick.xml` before deploying. Its current `docBase` is `/var/lib/application-cluster/app-config/brand-apps/murmwick`. Compare the candidate WAR entries against this directory and preserve the separately managed downloads. For a browser update, check both the served script and its copy under `WEB-INF/classes/call-source/browser/`. Verify the published fingerprints at `/api/source` and the node identity at `/api/server` over HTTPS on each host.

Preserve Tokyo’s local versions of `SingleDatabaseConnections.class`, `SingleDatabasePool.class` and `StorageCluster.class` and verify the local warmup and pool settings. The release check selects the intended host with the node preference cookie. Wait for two successful readiness checks after Tokyo warms up. Check automatic routing separately from the public network.

After a context reload, an old storage worker that outlives the drain timeout can retain the coordinator lock. Check the servlet log for `OverlappingFileLockException` and check active workers before retrying. Keep the lock file intact. Confirm the application health endpoint and the admission service agree before routing traffic.

Before replacing any files, compute the candidate WAR's SHA-256 on the build machine. On Server 2 run the following command with the candidate digest and read access to the monitor configuration.

```sh
python3 -B scripts/check-release.py --candidate-sha256 "$CANDIDATE_SHA256"
```

A new digest requires a release review before installation, even when only a translation changed. Compare every changed WAR member and the active application files with the reviewed release. Preserve the prior measurements only if the review establishes that all capacity dependencies are identical. Otherwise repeat capacity validation. After publication run `python3 -B scripts/check-release.py` on **each host** and compare all three WAR digests. This checks local admission and the public HTTPS interfaces for Murmwick, Sumbrim, UCost and the portfolio. The home page and `/api/health` can still succeed during an admission failure.

The capacity monitor on Server 2 verifies the SHA-256 of `/var/lib/tomcat/webapps/murmwick.war` and protected classes inside the active application directory. Check every entry of the monitor's `capacityArtifacts` before installation. A mismatched hash can block requests on all three hosts. Keep validated binaries when their sources and contracts are unchanged. Changes to protected components require revalidation of the capacity model. After deployment or recovery verify admission and the active source fingerprints on all three nodes.

Server 1 keeps its local Tomcat, restricted database tunnel and JDBC TLS verification. For the Murmwick virtual host alone, `/etc/portfolio-apex/murmwick-transfer.inc` routes authentication, workspace, guest, provider, Live and desktop API requests through `murmwick-db-local.service` (loopback port 18882) to Server 2's loopback Tomcat connector. This keeps SQL round trips local to MySQL. Static content, node identity and health probes stay local. A working tunnel and Server 2 application are now needed for the forwarded paths. Test an authenticated workspace read through each of the three public entrances after deployment. To revert routing, restore the previous Murmwick include, validate and reload Nginx, then stop the extra tunnel. The original database tunnel remains necessary.

Files and their bytes, metadata, trash, quota reservations and operation state are stored in the shared database. Atomic transactions, a shared guard, immutable identity generations and operation UUIDs protect concurrent work. Unknown outcomes retain their original IDs and are queried before any retry; provider billing is not guaranteed exactly once. The bounded per-JVM connection pool has at most four physical connections with a 64-entry prepared-statement cache.

Guest admission counts unexpired sessions, including a renewed session when it re-enters the active set. The active guest quota excludes expired usage while the storage ledger and disk reserve checks retain it. Completed provider receipts remain queryable. Only claimed, sent or unconfirmed requests count against pending request limits.

Each account has a 2,000,000,000-byte library quota including trash and pending reservations. The disk safety floor is 4,000,000,000 bytes, with physical availability checked by the capacity admission mechanism; privileged system activity may cross a filesystem reservation. Uploads can be rejected before the account quota if disk capacity is insufficient. Two simultaneously near-full quotas have not been validated by a full physical fill test.

See [storage and recovery](docs/distributed-storage.md) for the current data and operation contract. Use `Linux_Server_*/SERVER_CURRENT_STATE.md` and `Linux_Server_*/Recovery_Tools/README.md` in local OneDrive. Preserve protected database configuration, vault keys, TLS, identity/session state and a verified recovery copy; do not place credentials in the source or deployment archive.

### Regional tester access

The verification form opens in English. Select **中文** to read the same prompt and validation errors in Chinese. Switching languages works without JavaScript and preserves any text already entered.

The server checks the visitor's IP against DB-IP Country Lite. Visitors identified as CN, HK or MO must enter the tester password; an unknown location also requires verification. The password is checked on the server and grants access for the current Tomcat session. Do not put it in source code, the WAR, or Nginx access logs.

The current entry configuration controls trusted client-IP handling. The application uses its privately configured country database and reloads an atomically replaced file. IP geolocation is approximate and can be affected by VPNs and proxies.

The tester credential is maintained in the protected server configuration and is not stored in the project or WAR. If the country database cannot be read, the site requires tester verification; if the password is missing, restricted or unknown locations receive HTTP 503. DB-IP Country Lite attribution is displayed in the site and verification page.

Health: `GET /api/health`. JSON endpoints `POST /api/run`, `POST /api/batch` and `POST /api/check` require `X-Murmwick-Client: web`. `MURMWICK_PUBLIC_ORIGIN` can configure the permitted site origin; it cannot add third-party API destinations.

## Repository contents

See the [model catalogue review](docs/flagship-model-review.md) and [Tomcat reverse proxy security guide](docs/tomcat-proxy-security.md).

| Path | Purpose |
| --- | --- |
| `src/main/java/com/murmwick/` | Servlets, provider protocols, streaming, media, batches, realtime voice, parameter validation and source access |
| `src/main/webapp/` | Bilingual interface, styles and browser interactions |
| `src/main/resources/` | Generated catalogue and official platform links |
| `src/test/` | Java and JavaScript regression tests |
| `research/official-models.json` | Reproducible model catalogue with per-model settings and references |
| `scripts/` | Catalogue generation, build and deployment |
| `deploy/` | Nginx and certificate-renewal configuration |
| `docs/` | Current catalogue, settings and verification notes |
| `.tools/` | Maven build distribution, including its third-party notices |
| `desktop/` | Windows desktop app, background worker, and installer tooling |
| `target/murmwick.war` | Build of the web workspace from this repository |

This repository mirrors the current local project files, including the build tools and latest WAR. Transient build output, operating-system metadata, logs and private environment files are excluded. Documentation is available in English and Simplified Chinese.

## File storage and recovery

Account file content and metadata live in the shared MySQL-backed storage. Quota includes trash and pending reservations; an uncertain operation retains its original ID and reservation until its state is confirmed or reconciled. Keep data, operation receipts and required encryption keys together when taking a backup. A verified encrypted backup is a point-in-time recovery copy, not a second live replica.

## Deployment identity and browser origins

The private `/var/lib/codex-validation/app-config/murmwick.properties` accepts `server.id=1` or `server.id=2` and `public.origins` as a comma-separated list of one or two exact HTTP(S) origins, without trailing slashes or paths. `GET api/server` returns only the numeric server ID and disables caching; missing or invalid identity configuration returns 503. HTTP actions and WebSocket handshakes use the same explicit origin allowlist. `MURMWICK_SERVER_ID` and `MURMWICK_PUBLIC_ORIGINS` are equivalent deployment environment overrides; the existing single-origin setting remains supported.

File lists are paginated with `page` and `pageSize` (maximum 100); responses include `page`, `pageSize`, `total`, `hasNext`, and the account-wide `used`/`quota` bytes, including trash and durable pending reservations. Pending uploads have a separate paginated list and explicit cancellation control.

## Identifier reuse

See [identifier reuse policy](docs/identifier-reuse.md) for the current safe numeric-ID scope, transaction and generation requirements, and identifiers that must not be recycled.

[GeoNames index and update instructions](src/main/resources/geonames/README.txt)
