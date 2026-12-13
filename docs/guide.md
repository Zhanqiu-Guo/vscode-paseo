# Using Sidebar for Paseo

[中文指南](guide.zh-CN.md) · [Overview](../README.md)

## Install and upgrade

Connect to the host that runs Paseo. In a trusted workspace check `node -v`, `paseo status` and `paseo provider ls`. Use Node 22.22+ with the npm CLI and its SDK. Download a [VSIX](https://github.com/Zhanqiu-Guo/vscode-paseo/releases), run **Extensions: Install from VSIX…** and confirm installation on the SSH host. If the VSIX is on the remote machine, run `code --install-extension /path/to/vscode-paseo-0.5.0.vsix` there. Upgrade 0.2 in place. Disable the old prototype `local-tools.paseo-sidebar` if installed. Save drafts before **Developer: Reload Window**.

## Start a session

Open Paseo in the Activity Bar or run **Paseo: Open in Editor**. Hover over the title to check the host and folder. Click the pencil or double-click the session title to rename it in Paseo. Press **+**, choose a provider, model and approval mode, then send with Ctrl+Enter or Cmd+Enter. The arrow sends a message. During a turn it becomes a two-bar button that interrupts the task. It does not pause for later resumption. You can draft a follow-up while it runs.

- **Approvals** Hover over the approval icon next to Send for the provider description. Click it to change mode. A shield represents regular review, a bolt automatic review and a warning triangle elevated access. Changes apply on first send for new sessions and immediately for existing ones. Auto-review in Codex and Auto in Claude or Antigravity follow different provider rules. Antigravity starts with Default when the host default is Full access. Review elevated modes in the confirmation dialog. No global defaults are changed.
- **History** Search non-archived sessions by title, provider or path. All projects includes other folders on this daemon. Follow-ups run in the original folder. Scroll up near the top of the transcript to load earlier pages without losing your place. Scroll up again to retry after an error.
- **Settings** Choose a multi-root folder, preferred provider, tool visibility and Enter behavior. Open a worktree root for an exact match. New sessions reuse a single matching Paseo workspace or use the chosen directory.
- **Usage** Click the chart or context indicator. The top section shows the latest reported context occupancy and token metrics. Account limits and reset times appear separately. A dash indicates missing data. Refresh to request updated account reports.
- **References** Drop a workspace file, use the paperclip, or select code and run **Paseo: Add Reference to Chat**. This inserts a path and optional line range, not the file contents. Save changes first. Click a local Markdown link or a path like `src/main.ts:12` to jump to a line. Paths outside the selected folder are rejected.

If Antigravity is missing, run `paseo provider diagnostic antigravity` and `paseo provider models antigravity` on the extension host, check login and PATH, then refresh. Metadata requires a local socket or loopback endpoint and a compatible SDK alongside the CLI. Custom wrappers and password-protected TCP connections may limit discovery. Do not send secrets on shared machines. Prompts can appear in process arguments.


## Tool activity and connections

Expand a group or an individual Read or Bash row to inspect reported commands, outputs and errors. A check means completed, a cross means failed, a slash means canceled and a clock means running. Text has a gray lines icon. Long output is truncated in the middle. Collapse tools summarizes all groups. Expand tools opens the details. Check for sensitive output before sharing screenshots.

Click the model next to the paperclip. Hover over or click a provider on the left, search its models and select one on the right. Escape closes the picker. Click the adjacent thinking level to change it. Replies use the reported message model when available, falling back to the session model or provider. Idle sessions can switch models within the same provider. Thinking options depend on the model. Auto uses the provider default. Hover over the context ring for token counts or click for usage. A dashed ring means no data yet.

The microphone opens editor dictation with VS Code speech support. Review the temporary editor and choose Insert into draft before sending. Git changes opens a repository diff through VS Code Git, including your own edits.

In Settings, open Workspace tools. Mobile pairing runs `paseo pair` in a separate terminal after confirmation. Keep codes private. See [Paseo connectivity](https://paseo.sh/docs/connectivity) for relay setup. Manage hosts registers SSH or WSS addresses and enables, disables or removes registrations. Switch working hosts through Remote SSH windows.

Schedules lists jobs on this daemon. Pause, resume, run once or delete a job. To create one, start a new chat, choose a model and permissions and leave the prompt unsent. Open Schedules and create from draft. Check the folder, permissions and five-field UTC cron expression before confirming. Recurring runs may incur charges.
