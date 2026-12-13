# Sidebar for Paseo

[简体中文](README.zh-CN.md) · [Download the VSIX](https://github.com/Zhanqiu-Guo/vscode-paseo/releases) · [Paseo CLI](https://paseo.sh/docs/cli.md)

Start a Codex, Claude Code or Antigravity task, switch between sessions and follow the latest output from a VS Code sidebar. With Remote SSH, the extension and Paseo run on the same remote machine. No extra port forwarding or relay is required.

This is an independent, unofficial extension. Paseo and the model providers are installed separately.

[User guide](docs/guide.md) · Installation, history, approval modes, references and usage. Screenshots use sample data.

Click the model next to the paperclip. Click a provider to browse its models, then click one to select it. Adjust thinking in the same toolbar. Hover over the context ring for token counts or click for usage. Open Workspace tools in Settings for Git diffs, mobile pairing, host registration and schedules.

Confirm a provider handoff on the next send. Click the combined model and effort button to choose a model. Click the current mode to change permissions. Both menus offer effort, Ultracode and speed controls when supported. Expand Subagents to inspect activity, delegate tasks or set routing preferences.

![Model picker](docs/images/picker-dark.png) ![Tool details](docs/images/tools-light.png) ![Speed](docs/images/speed-dark.png) ![Subagents](docs/images/workers-light.png)

## Try the alpha

1. Open a trusted project folder in VS Code 1.85 or later. For Remote SSH, connect to the machine running the daemon first.
2. In the integrated terminal, run `paseo status`. If needed, follow the [Paseo setup guide](https://paseo.sh/docs) and sign in to your preferred provider on that machine.
3. Download the VSIX from Releases. Run **Extensions: Install from VSIX…** and select the file. In a remote window, confirm the extension is installed under **SSH**.
4. Choose **Paseo** in the Activity Bar. Check the displayed directory, choose a provider and send a prompt with Ctrl+Enter or Cmd+Enter. For example, try “Summarize the test layout without changing files.”

The first folder in a multi-root window is the starting directory. **All projects** also lists sessions in other folders on this daemon. A follow-up uses the selected session’s own directory once the current task ends. The list refreshes automatically. Bookmark sessions and filter them in History.

## Compatibility and troubleshooting

- Tested against Paseo CLI 0.21.2 on a Linux extension host. A Windows desktop can connect to a Linux host over Remote SSH. Native Windows CLI shims and macOS have not been verified.
- If the CLI cannot start, set `paseoSidebar.executable` in local or remote user settings to an absolute executable path. Ensure Node is available to the extension host. Check `paseo ls --global` on the same host and account.
- The sidebar loads 80 recent timeline entries, loads earlier pages as you scroll up and follows new events while visible. Markdown and code highlighting run locally. Inline HTML and external images are disabled. The up arrow changes to a two-bar interrupt button during a task. Review individual requests in the confirmation dialog. If the summary lacks context, inspect the operation in Paseo before deciding. If a request times out, inspect the session before resending.
- An expired cluster allocation may stop the daemon. Reconnect to the new compute node and check the daemon there.

## Privacy and permissions

The extension invokes the installed CLI directly. It requests session metadata from the daemon and filters the list locally. It has no telemetry. Drafts live in the webview while it is open. Prompts are passed as process arguments and may be visible to other users on some shared systems. Never paste credentials. The daemon and provider can retain prompts, access files and execute actions according to their own settings. Provider charges may apply.

## Development

With Node.js 22.22+ and npm, run `npm ci --ignore-scripts`, `npm test` and `npm run package`. See [Contributing](CONTRIBUTING.md) for testing and release instructions.

MIT licensed. Thanks to [Paseo](https://github.com/getpaseo/paseo) for the CLI.


Provider logos are bundled locally from [Lobe Icons](https://github.com/lobehub/lobe-icons). See the [license](assets/PROVIDER_ICONS_LICENSE.txt).
