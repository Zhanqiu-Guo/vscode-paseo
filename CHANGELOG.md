# Changelog

## 0.6.2 — Preview

- Combine model and effort in one button and show the current approval mode beside its icon.
- Share effort, Ultracode and speed controls across both menus when the provider supports them.
- Show model descriptions and format GPT names with spaces while preserving provider IDs.

## 0.6.1 — Preview

- Separate the approval menu from effort and speed settings. Show speed tiers inline.
- Start with a single-line composer, grow it with the draft and show provider logos.
- Select providers on click or keyboard activation and add an optional Claude cache estimate.

## 0.6.0 — Preview

- Switch providers on next send, stage model choices during a run and allow dormant session controls.
- Add direct subagent delegation, workspace routing preferences and expandable child activity.
- Combine mode, effort and provider-specific Fast, Ultracode or speed controls.
- Refresh sessions automatically, pin bookmarks and move manual reconnection to Settings.

## 0.5.1 — Preview

- Browse providers and search their models in one two-column picker.
- Combine attachments, model, thinking, context and approval controls in one toolbar.
- Rename sessions in Paseo, move host details to the title tooltip and show model names on replies.

## 0.5.0 — Preview

- Load older messages on upward scroll and keep the transcript anchored.
- Refresh the sidebar layout, code blocks and composer. Add a compact context ring and model and thinking controls for idle sessions.
- Add Git diff review, editor dictation, mobile pairing, host registration and schedule management.

## 0.4.1 — Preview

- Restore compact, wrapping suggestion links while keeping the recent sessions divider.

## 0.4.0 — Preview

- Use one composer button that switches between send and interrupt as the selected session runs.
- Separate suggestions from recent sessions and add a direct history shortcut.
- Group consecutive tool calls, expand their details and collapse activity across the timeline. Distinguish outcomes with labeled icons.

## 0.3.0 — Preview

- Discover available providers including Antigravity, select models and change native approval modes.
- Add searchable sessions, editor tabs, file and selection references, and worktree matching.
- Show reported context, token metrics and account quotas separately.
- Pair foregrounds and backgrounds for four VS Code theme families. Add English and Chinese guides.

## 0.2.0 — Preview

- Follow the selected timeline and retry after disconnects. Hide the sidebar to close the stream.
- Render Markdown tables, highlight code and copy individual blocks.
- Stop the selected session and review individual permission requests with a confirmation dialog.
- Tests use a simulated stream and permission responses. Real daemon checks covered session and permission listing only.

## 0.1.0 — Alpha

- Create Codex and Claude Code sessions through the Paseo CLI.
- Queue follow-ups, switch sessions and read recent logs from the sidebar.
- Filter by project, keep separate drafts and follow the VS Code language in English or Chinese.
- Run on a Remote SSH extension host with no additional network listener.
