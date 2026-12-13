# Using Sidebar for Paseo

[中文指南](guide.zh-CN.md) · [Overview](../README.md)

## Install and upgrade

Connect to the host that runs Paseo. In a trusted workspace check `node -v`, `paseo status` and `paseo provider ls`. Use Node 22.22+ with the npm CLI and its SDK. Download a [VSIX](https://github.com/Zhanqiu-Guo/vscode-paseo/releases), run **Extensions: Install from VSIX…** and confirm installation on the SSH host. If the VSIX is on the remote machine, run `code --install-extension /path/to/vscode-paseo-0.6.1.vsix` there. Upgrade 0.2 in place. Disable the old prototype `local-tools.paseo-sidebar` if installed. Save drafts before **Developer: Reload Window**.

## Start a session

Open Paseo in the Activity Bar or run **Paseo: Open in Editor**. Hover over the title to check the host and folder. Click the pencil or double-click the session title to rename it in Paseo. Press **+**, choose a provider, model and approval mode, then send with Ctrl+Enter or Cmd+Enter. The arrow sends a message. During a turn it becomes a two-bar button that interrupts the task. It does not pause for later resumption. You can draft a follow-up while it runs.

- **Approvals** Hover over the approval icon next to Send for the provider description. Click it to change mode. A shield represents regular review, a bolt automatic review and a warning triangle elevated access. Changes apply on first send for new sessions and immediately for existing ones. Auto-review in Codex and Auto in Claude or Antigravity follow different provider rules. Antigravity starts with Default when the host default is Full access. Review elevated modes in the confirmation dialog. No global defaults are changed.
- **History** Search non-archived sessions by title, provider or path. All projects includes other folders on this daemon. Follow-ups run in the original folder. Scroll up near the top of the transcript to load earlier pages without losing your place. Scroll up again to retry after an error.
- **Settings** Choose a multi-root folder, preferred provider, tool visibility and Enter behavior. Open a worktree root for an exact match. New sessions reuse a single matching Paseo workspace or use the chosen directory.
- **Usage** Click the chart or context indicator. The top section shows the latest reported context occupancy and token metrics. Account limits and reset times appear separately. A dash indicates missing data. Refresh to request updated account reports.
- **References** Drop a workspace file, use the paperclip, or select code and run **Paseo: Add Reference to Chat**. This inserts a path and optional line range, not the file contents. Save changes first. Click a local Markdown link or a path like `src/main.ts:12` to jump to a line. Paths outside the selected folder are rejected.

If Antigravity is missing, run `paseo provider diagnostic antigravity` and `paseo provider models antigravity` on the extension host, check login and PATH, then choose Reconnect in Settings. Metadata requires a local socket or loopback endpoint and a compatible SDK alongside the CLI. Custom wrappers and password-protected TCP connections may limit discovery. Do not send secrets on shared machines. Prompts can appear in process arguments.


## Tool activity and connections

Expand a group or an individual Read or Bash row to inspect reported commands, outputs and errors. A check means completed, a cross means failed, a slash means canceled and a clock means running. Text has a gray lines icon. Long output is truncated in the middle. Collapse tools summarizes all groups. Expand tools opens the details. Check for sensitive output before sharing screenshots.

Click the model next to the paperclip. Click a provider on the left, search its models and select one on the right. Escape closes the picker. Click the adjacent thinking level to change it. Replies use the reported message model when available, falling back to the session model or provider. Idle and dormant sessions can change models within a provider. Thinking options depend on the model. Auto uses the provider default. Hover over the context ring for token counts or click for usage. A dashed ring means no data yet.

The microphone opens editor dictation with VS Code speech support. Review the temporary editor and choose Insert into draft before sending. Git changes opens a repository diff through VS Code Git, including your own edits.

In Settings, open Workspace tools. Mobile pairing runs `paseo pair` in a separate terminal after confirmation. Keep codes private. See [Paseo connectivity](https://paseo.sh/docs/connectivity) for relay setup. Manage hosts registers SSH or WSS addresses and enables, disables or removes registrations. Switch working hosts through Remote SSH windows.

Schedules lists jobs on this daemon. Pause, resume, run once or delete a job. To create one, start a new chat, choose a model and permissions and leave the prompt unsent. Open Schedules and create from draft. Check the folder, permissions and five-field UTC cron expression before confirming. Recurring runs may incur charges.

## Provider handoff and effort

Choose another provider and model in the existing chat. Click the Next turn chip to cancel. The current run continues until it ends. Switching chats clears the selection. Confirm the target, mode and folder on the next send. Paseo keeps the session ID and passes context to the new provider. This can stop native subtasks and does not guarantee a verbatim copy of all history. Check the active model and transcript before retrying an uncertain delivery.

Click the combined model and effort button to choose a model. Click the current mode to change permissions. Both menus offer effort, Ultracode and speed controls when supported. GPT names appear with spaces (e.g. GPT 5.5). Search also accepts the original model ID. Shift+Tab cycles modes. A selects automatic effort and the dots select model-specific levels. Fast and Ultracode are independent controls. Some models offer inline speed buttons. Availability comes from the host and costs may vary.

While visible, home refreshes about every 15 seconds. Sessions follow new events and refresh metadata about every 20 seconds. Settings → Reconnect reloads provider discovery. Bookmark a session to pin it and use the home bookmark to filter history. Bookmarks are local to VS Code and keyed by host.

## Composer and cache timing

The prompt starts at one line and grows with the text. Click a provider or press Enter to browse its models. Hover and keyboard focus alone keep the current list.

After a recent Claude reply the toolbar may show `≈4m`. Hover for an estimated countdown or click for usage. Choose five minutes, one hour or Off under Claude cache estimate. This local timer uses the latest identifiable Claude reply. It does not change server caching or send keepalive requests. Paseo does not report an exact expiration time, so a cache hit is not guaranteed. See [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).

![Model settings](images/effort-light.png) ![Speed](images/speed-dark.png)

## Subagents

Expand Subagents to see linked Paseo children and provider-native tasks. The open list refreshes about every 6.5 seconds. Expand a task for messages and tool summaries from its last 35 events. Elapsed time is estimated from creation and last update. Usage, cost and model appear only when reported.

- **Delegate** Choose a task category, model and approval mode, enter the child prompt and confirm the workspace. The linked child shares the parent workspace. Concurrent edits can conflict. Open a listed child session for full output or approvals.
- **Routing** Use Subagents or Settings to configure the VS Code workspace. Off is the default. Auto lets the parent decide. Inherit requests the parent model. Custom maps research, implementation, review and second opinion to provider/model pairs. Choose Save rules. Direct delegation uses these mappings or asks for a model in Auto and Off.
- **Scope** Enabled preferences append delegation instructions to outgoing prompts. Automatic delegation depends on the parent following those instructions and having access to Paseo orchestration tools. They do not override native subagent tools. Off removes the instructions. Delegation can share task context with other providers and incur charges.
