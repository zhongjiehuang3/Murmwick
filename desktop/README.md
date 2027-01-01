# Murmwick for Windows · First preview

[English](README.md) · [简体中文](README.zh-CN.md)

Murmwick Desktop runs in a native WinUI 3 window on Windows 10 version 22H2 (build 19045) or Windows 11, on x64 PCs. Its separate worker can run recurring AI tasks while the Windows account is signed in and the computer is awake.

[Download the first Windows preview](https://murmwick.zhongjiehuang.com/downloads/)

## Use the app

1. Select the desktop download icon in the web workspace and confirm Windows. Open the downloaded setup file. It installs Murmwick for the current Windows user and starts the app when it finishes.
2. Select **Sign in to Murmwick** in the sidebar and approve the connection in your browser. The app displays the name saved to your account and uses your website chat model and active OpenAI key. On upgrade, Murmwick reuses your saved account memory connection. If an older sign-in needs approval, choose **Connect account sync** in the sidebar and confirm the same account on the website. Use **Refresh from website** after changing a website API key or model. After connecting, new Windows chats appear in the same account on the website, including empty chats, questions and replies. Pending changes upload when the PC reconnects. Older chats without an account owner and local files remain on the PC. Manual model connections are under **Settings → Advanced tools → Model and reasoning → Model connections**.
3. Type a message or click the microphone to speak. The waveform follows the microphone level and live transcription previews the words as you speak. Click the microphone again to finish and send. If you already have a draft, it adds the words to that draft. Voice transcription uses the connected OpenAI key. **Settings → Advanced tools → Model and reasoning** contains model controls. Enter sends and Shift+Enter inserts a line break.
4. Use the file picker for UTF-8 text, CSV, JSON, PDF, PNG, JPEG or WebP. Text files can contain up to 96,000 bytes. PDFs and images can be up to 6 MiB each. PDF analysis uses OpenAI. Other providers need a vision model for images.
5. Open the **All-purpose chat** menu for image generation and editing, audio-file transcription and live voice. The selected audio or image input goes to OpenAI. Use Read aloud on a chat reply to hear it through an installed Windows voice.
6. Open Scheduled tasks to save a recurring prompt, check past runs, or start the worker at sign-in. A recurring task uses the model configured for its chosen connection. Change the default cloud model in Settings to change the model used by future OpenAI runs.
7. Select **Device** in the app header to see 5- or 30-minute trends for CPU, memory, GPU and disks. Expand a category for network and power trends, capacity bars or a process ranking. The background worker collects readings about every two seconds while the Windows session and worker are running. Expand **Hardware and firmware** for device inventory. Windows and hardware drivers determine which measurements are available.
8. Ask chat “How is my PC running?”, “Why is my computer slow?” or “最近半小时电脑为什么变慢？”. Murmwick compares live readings with recent history and an earlier baseline when enough samples exist, then offers steps for the observed pressure. The composer shows **Local device analysis** for these questions. Local analysis needs no provider key.

**Account memory.** Murmwick reuses the saved memory connection after upgrading. Enable **Long-term memory** on Windows or **Memory** on the website. “Remember that …” saves a short note immediately, including offline. The worker syncs saved notes while signed in, normally within a minute of reconnecting. “What do you remember about me?” works offline. Switch accounts to switch the memory cache. Workbook practice shares the next topic only. Review conflicting drafts in Long-term memory. Anonymous notes, local files and device history stay on the PC. Text included in a synced conversation is visible in the website chat.

**Offline chat.** While online, select **Set up offline chat** in the sidebar. The 491 MB Qwen2.5-0.5B-Instruct download resumes after interruption and is checked against its SHA-256 before use. Automatic mode starts it on demand for simple text chats, including after restarting without internet. You can also choose **Offline Qwen** in model settings. Search, hosted tools and PDF input still require a cloud connection. Existing manually configured local engines remain available.

OpenAI web search returns links to sources. Hosted data analysis uses OpenAI's Code Interpreter tool. The desktop streams directly from OpenAI, a local Ollama server or the configured compatible API. The OpenAI options in Settings combine chat models from the [shared catalogue](../docs/model-catalog.md) with GPT-6.1 Terra and GPT-6 Luna. See [`ModelCatalog`](Murmwick.Core/Models.cs) for the selection list. Turn on **Search the web** next to the attachment button to look up current information.

Open **Settings → Language / 界面语言** to switch between English, Simplified Chinese and the Windows language. To update, finish active work, close Murmwick and run the newer setup from the download page. Setup replaces the installed app and preserves its local data.

**Operate this PC** starts enabled and remembers your choice. Enter a request such as `打开终端` or `读取 "C:\Users\YourName\Documents\账单.txt"`. Include a destination to copy a file or save a PDF. Use a full local path or a folder name such as Desktop, Documents or Downloads. Murmwick runs supported local actions with your Windows account. Switch off **Operate this PC** to return to ordinary chat.

Complex tasks use the account's OpenAI connection, with Luna or Terra selected automatically. Murmwick shows the plan and the verified results in the conversation. It can read local text and searchable PDFs, create and update text files, copy and move files, open installed apps and use supported Windows accessibility controls. Relevant tool results go to the model for planning and the task record stays on the PC. Clearing the DNS cache and checking the Windows image use Windows UAC.

Ask for a PDF or say **把刚才的回复保存成 PDF**. Use a directory or full PDF filename in the request when computer operation is on. The default location is Desktop. With computer operation off, use **Save PDF** on the generated file card to choose a location.

Say **把这批领料和工时做成 Excel，存到文档** and select the folder of source tables when prompted. Use a batch for one production period, with headers such as `产品,领料数量,材料单价` for material and `产品,机器工时,完工数量,人工成本` for work logs. An optional table with a `制造费用` column supplies shared costs for allocation by machine hours. UTF-8 CSV and ordinary XLSX tables are supported. Open the workbook from the result and check its `Review` sheet for missing or inconsistent data. Say **把刚才那份按产品汇总** to add a summary to the same workbook.

Say **把这批照片按拍摄日期整理** to save verified copies in date folders under `Murmwick Photos`. Photos without an original capture date go into `Unknown date`. To resume an interrupted local workbook or photo task, open its conversation and say **继续刚才的任务**.

The main window and background worker start at Windows sign-in. Closing with active work or an unsent draft prompts for confirmation.

## Local data

Murmwick stores chats, attachments, memories, preferences and task runs in SQLite under `%LOCALAPPDATA%\Murmwick`. The app stores API keys in Windows Credential Manager and scopes each compatible API key to its configured HTTPS base. Uninstalling removes the application and stops the worker. User data and saved credentials are retained.

Device history uses the same local SQLite database. The worker starts in the background at Windows sign-in and when the installed app opens. It keeps collecting after the panel and main window close, and keeps one historical sample per 15-second interval for seven days. The sign-in option in Scheduled tasks controls future logins. Device reports saved in chat are excluded from later provider requests.

Murmwick sends a Windows notification for sustained CPU, memory, disk, GPU or reported thermal pressure. It checks a two-minute window and compares it with up to two hours of earlier local readings when enough history exists. It waits for recovery before repeating the same condition and sends at most one notification per 30 minutes. Open **Device → Latest performance alert** or ask “What was the latest performance alert?” for the evidence and steps. Alert records are kept locally for seven days, including when Windows notifications are disabled.

A cloud request can include recent conversation messages, a relevant local memory if enabled, and the selected or most recent supported attachment in that context. A local model runs inference on the device. Signed-in chats still sync when account chat sync is connected. OpenAI requests use `store: false`. Provider data handling remains subject to the provider's policy.

The worker runs up to two tasks at a time. One overdue run is eligible when the computer resumes. Closing the window leaves the worker running. Scheduled tasks do not start before Windows sign-in. Windows notifications surface completed jobs when notifications are enabled. Windows Task Manager can stop the worker. Interrupted requests are recorded without automatically replaying the provider call.

## Build and distribution

### Portable tests

From `desktop/`, use the .NET 10 SDK specified in [`global.json`](global.json). The tests use the same [model catalogue](../src/main/resources/catalog.json) as the web build.

```powershell
dotnet test Murmwick.Tests/Murmwick.Tests.csproj -c Release
```

### Windows package

On x64 Windows, install the same .NET 10 SDK, PowerShell 7.4 or later and Inno Setup 6. Install the x64 VC++ Redistributable or set `VCToolsRedistDir`. The build verifies the pinned llama.cpp `b12753` Windows CPU runtime and bundles its inference libraries and the Microsoft-signed x64 Visual C++ redistributable DLLs. To use a cached runtime ZIP, pass `-QwenRuntimeArchive`. NuGet restores the Windows SDK build tools.

A Git checkout requires Git. The downloadable desktop source ZIP includes the source commit stamp and model catalogue. Extract the full ZIP and run the following command from `desktop/`.

```powershell
./build-windows.ps1
```

The build writes `out/app/Murmwick.exe`, then places the self-contained installer, SHA-256 checksum and package manifest in `out/release/`.

With Python 3 on `PATH`, run `./verify-windows.ps1` in a disposable Windows profile to check automatic installation and startup, live device readings, local chat, background execution and uninstall. To check the SQLite upgrade, pass the previous installer path with `-PreviousInstaller`. The GitHub workflow offers an optional manual build and installation check.

### Distribution and signing

The build generates numeric installer metadata from UTC. The download page keeps stable filenames and displays the SHA-256 links. Keep the verified installer, its matching source ZIP and checksums off the servers. Use [`publish-windows-download.py`](../deploy/publish-windows-download.py) to replace the live download on each serving host. Pass the current installer digest via `--expect-preview-sha256` and the previous page digest via `--expect-page-sha256` when supplying `--page`. The publisher verifies the staged files, swaps the preview directory and removes the displaced copy. After a WAR replacement, pass the same verified release directory with `--assets` to reattach the downloads.

For a signed website build, use Windows SDK SignTool with a publicly trusted code-signing certificate in the build user's `CurrentUser\My` store and its accessible signing key. Run `./build-windows.ps1 -SigningThumbprint <thumbprint> -TimestampUrl <RFC3161-HTTPS-URL> -SignToolPath <signtool.exe-path>`. This signs the Murmwick executables and libraries and lets Inno Setup sign the installer and uninstaller. The build verifies the installer and payload before writing the checksum. Run `./verify-windows.ps1` to check the installed uninstaller. Use a new internal installer build number when replacing an archived preview, then update the download page's signature notice after verifying the package on both origins.

### Windows release checks

Before publishing, verify the Windows install and the live OpenAI checks. On Windows, set `MURMWICK_OPENAI_TEST_KEY` for the test process and run `dotnet run --project Murmwick.LiveChecks -c Release -f net10.0-windows10.0.22000.0`. The live check uses synthetic PCM for audio, a new disposable Notepad window, and the consented Windows maintenance operations on the test machine. The unit tests also exercise a real loopback MCP server. For the optional manual CI run with live checks, provide the test key to the restricted `murmwick-windows-live` environment and allow the intended ref.

To verify Chinese task planning, file operations and Windows authorization on an interactive Windows test machine, append `-- pc-task` to the live check command. It uses a temporary folder and checks the copied bytes and that Notepad opens. Approve the DNS cache test in Windows when prompted.

## Features in the preview

The preview includes streaming chat, attachments, Markdown and tables, sources, image generation and editing, recorded speech transcription, local read-aloud, device status, local memory and recurring tasks. The app uses plain text for formulas.

- **Live voice.** All-purpose chat → Live voice connects the selected Windows microphone to OpenAI Realtime. Speak while Murmwick replies to interrupt it, or use **Mute microphone** and **Disconnect**. Save a transcript when you want a local copy. Windows audio device settings apply to the microphone and default output.
- **Projects.** Use the folder button in the sidebar to create a project and import UTF-8 documents or PDFs with a text layer. Murmwick indexes files locally, keeps each project's conversations separate, and shows the source sections used in a reply.

### Learn with a workbook

Say “教我制造业成本核算” or “teach me manufacturing costing” with Operate this PC enabled to start with a small simulated factory batch. To use your records, generate a cost workbook and select **Learn with this workbook**. Each step highlights inputs with their sheet and cell addresses. Enter or dictate a number to check it locally, or ask a question about the visible step. Read aloud uses Windows speech. A Mandarin lesson uses the linked OpenAI speech API if Windows has no Chinese voice installed. Spoken input uses your linked OpenAI connection and shows captions or an input meter. A follow-up question sends the current step and recent questions to the selected model.

The learning notebook on this PC keeps worked examples, attempts, explanations, personal notes and the next step. “继续学” or “resume my lesson” reopens the workbook. Returning on a later local calendar day starts a new practice issue before returning to the pending exercise. Replacement data gets its own progress. Unit-cost practice assumes no opening or closing work in progress.
