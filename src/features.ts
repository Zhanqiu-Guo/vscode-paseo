import * as vs from "vscode";
import { homedir } from "node:os";
import { relative, basename } from "node:path";
import { runner, executable, Execute } from "./paseoClient";

const tr = (en: string, zh: string) =>
  vs.env.language.startsWith("zh") ? zh : en;
const prompt = (title: string, value?: string) =>
  vs.window.showInputBox({ title, value, ignoreFocusOut: true });
async function confirm(title: string, detail: string) {
  const yes = tr("Confirm", "确认");
  return (
    (await vs.window.showWarningMessage(
      title,
      { modal: true, detail },
      yes,
    )) === yes
  );
}
export async function reviewChanges(root: string) {
  const git = await vs.extensions.getExtension("vscode.git")?.activate();
  const api = git?.getAPI(1);
  const repo = api?.getRepository(vs.Uri.file(root));
  if (!repo)
    throw Error(
      tr(
        "Open a Git repository in VS Code.",
        "请先在 VS Code 中打开 Git 仓库。",
      ),
    );
  await repo.status();
  const changes: (vs.QuickPickItem & { left?: vs.Uri; right?: vs.Uri })[] = [];
  for (const [group, staged] of [
    ["indexChanges", true],
    ["workingTreeChanges", false],
    ["untrackedChanges", false],
  ] as const) {
    for (const c of repo.state[group] || []) {
      const uri = c.renameUri || c.uri;
      const newFile =
        c.status === 1 || c.status === 7 || group === "untrackedChanges";
      const removed = c.status === 2 || c.status === 6;
      changes.push({
        label: relative(repo.rootUri.fsPath, uri.fsPath),
        description: staged
          ? tr("Staged", "已暂存")
          : tr("Working tree", "工作区"),
        left: newFile
          ? undefined
          : api.toGitUri(c.originalUri || c.uri, staged ? "HEAD" : ""),
        right: removed ? undefined : staged ? api.toGitUri(uri, "") : uri,
      });
    }
  }
  if (!changes.length) {
    void vs.window.showInformationMessage(
      tr("No changes in this repository.", "当前仓库没有改动。"),
    );
    return;
  }
  const file = await vs.window.showQuickPick(changes, {
    title: "Git Diff · " + basename(repo.rootUri.fsPath),
    matchOnDescription: true,
  });
  if (!file) return;
  const blank = vs.Uri.parse("paseo-empty:/empty");
  await vs.commands.executeCommand(
    "vscode.diff",
    file.left || blank,
    file.right || blank,
    file.label + " · " + file.description,
  );
}
async function hostMenu(run: Execute) {
  const entries = JSON.parse(await run(["host", "ls", "--json"]));
  const items = [
    { label: tr("＋ Add Paseo host", "＋ 添加 Paseo 主机"), id: "" },
    ...entries.map((x: any) => ({
      label: x.label || x.serverId || x.registrationId,
      id: x.registrationId,
      description: String(x.status || ""),
      enabled: x.enabled,
    })),
  ];
  const selected = await vs.window.showQuickPick<{
    label: string;
    id: string;
    enabled?: boolean;
  }>(items, {
    title: tr("Paseo hosts · registration", "Paseo 主机 · 注册管理"),
  });
  if (!selected) return;
  if (!selected.id) {
    const url = (
      await prompt(
        tr(
          "Trusted SSH URL or wss://host:port (no secrets)",
          "可信 SSH 地址或 wss://主机:端口，请勿输入密钥",
        ),
      )
    )?.trim();
    if (!url) return;
    if (!/^(?:ssh:\/\/(?:[\w.-]+@)?|wss:\/\/)[\w.\[\]:-]+\/?$/.test(url))
      throw Error("Expected ssh://user@host or wss://host:port");
    if (!(await confirm(tr("Connect to this host?", "连接此主机？"), url)))
      return;
    await run(["host", "add", url, "--json"]);
  } else {
    const action = await vs.window.showQuickPick(
      [selected.enabled ? "disable" : "enable", "rm"],
      { title: selected.label },
    );
    if (!action || !(await confirm("Paseo host · " + action, selected.label)))
      return;
    await run(["host", action, selected.id, "--json"]);
  }
  void vs.window.showInformationMessage(
    tr("Host registration updated.", "已更新主机注册信息。"),
  );
}
export type ScheduleDraft = {
  provider: string;
  model?: string;
  mode: string;
  thinking?: string;
  text: string;
};
async function schedules(run: Execute, root: string, draft?: ScheduleDraft) {
  const list = JSON.parse(await run(["schedule", "ls", "--all", "--json"]));
  const items = [
    {
      label: tr("＋ New schedule from draft", "＋ 用当前草稿新建定时任务"),
      id: "",
    },
    ...list.map((x: any) => ({
      label: x.name || x.id,
      id: x.id,
      description: [x.status, x.cadence].join(" · "),
      detail: x.nextRunAt || "",
      status: x.status,
    })),
  ];
  const item = await vs.window.showQuickPick<{
    label: string;
    id: string;
    status?: string;
  }>(items, { title: tr("Schedules · this daemon", "当前服务的定时任务") });
  if (!item) return;
  if (!item.id) {
    if (!draft?.text.trim())
      throw Error(
        tr(
          "Start a new session, select a model and type a draft without sending it.",
          "请打开新对话，选好模型并输入任务草稿，无需发送。",
        ),
      );
    const name = await prompt(tr("Schedule name", "任务名称"));
    if (!name?.trim()) return;
    const cron = await prompt(
      tr("Cron · 5 fields · UTC", "Cron · 五个字段 · UTC"),
      "0 13 * * 1-5",
    );
    if (!cron) return;
    if (cron.trim().split(/\s+/).length !== 5 || !/^[\d *,\/-]+$/.test(cron))
      throw Error("Invalid cron");
    const provider = draft.provider + (draft.model ? "/" + draft.model : "");
    if (
      !(await confirm(
        tr(
          "Create recurring agent runs? Charges may apply.",
          "确认周期性运行助手？可能产生费用。",
        ),
        [
          name,
          root,
          cron + " UTC",
          provider,
          draft.mode,
          draft.thinking,
          draft.text,
        ].join("\n"),
      ))
    )
      return;
    await run([
      "schedule",
      "create",
      "--name",
      name,
      "--cron",
      cron,
      "--timezone",
      "UTC",
      "--cwd",
      root,
      "--provider",
      provider,
      "--mode",
      draft.mode,
      ...(draft.thinking ? ["--thinking", draft.thinking] : []),
      "--json",
      "--",
      draft.text,
    ]);
  } else {
    const action = await vs.window.showQuickPick(
      [item.status === "paused" ? "resume" : "pause", "run-once", "delete"],
      { title: item.label },
    );
    if (
      !action ||
      !(await confirm(
        "Paseo schedule · " + action,
        item.label + "\n" + item.id,
      ))
    )
      return;
    await run(["schedule", action, item.id, "--json"]);
  }
  void vs.window.showInformationMessage(
    tr("Schedule updated.", "定时任务已更新。"),
  );
}
export async function manage(
  type: string,
  setting: string,
  root: string,
  draft?: ScheduleDraft,
) {
  if (type === "diff") return reviewChanges(root);
  if (type === "hosts") return hostMenu(runner(setting));
  if (type === "schedules") return schedules(runner(setting), root, draft);
  if (type === "pair") {
    if (
      !(await confirm(
        tr("Open mobile pairing?", "打开手机配对？"),
        tr(
          "Use a private terminal. The pairing code can grant control of this host. Paseo may ask to enable relay.",
          "配对码可以授予此主机控制权。请在私密环境操作，Paseo 可能提示开启中继。",
        ),
      ))
    )
      return;
    const terminal = vs.window.createTerminal({
      name: "Paseo · Pair",
      shellPath: "/bin/sh",
      shellArgs: [
        "-c",
        '"$1" pair; printf "\nEnter to close "; read -r answer',
        "paseo-pair",
        executable(setting),
      ],
      env: { PATH: homedir() + "/.local/bin:" + process.env.PATH },
      cwd: root,
      isTransient: true,
    });
    terminal.show();
  }
}

let recording = false;
export async function dictate() {
  if (recording)
    throw Error(
      tr("Finish the current dictation first.", "请先结束当前听写。"),
    );
  const start = "workbench.action.editorDictation.start";
  if (!(await vs.commands.getCommands(true)).includes(start))
    throw Error(
      tr(
        "Editor dictation is unavailable. Enable VS Code Speech or use OS dictation in the prompt.",
        "编辑器听写不可用。请启用 VS Code Speech，或在输入框使用系统听写。",
      ),
    );
  recording = true;
  try {
    const doc = await vs.workspace.openTextDocument({
      language: "plaintext",
      content: "",
    });
    const editor = await vs.window.showTextDocument(doc, {
      viewColumn: vs.ViewColumn.Beside,
      preview: false,
    });
    try {
      await vs.commands.executeCommand(start);
      const insert = tr("Insert into draft", "插入草稿");
      const choice = await vs.window.showInformationMessage(
        tr(
          "Dictate into this temporary editor, then insert the text into Paseo.",
          "请在临时编辑器中听写，确认后插入 Paseo 草稿。",
        ),
        insert,
        tr("Cancel", "取消"),
      );
      if (choice === insert && !doc.isClosed) return doc.getText().trim();
    } finally {
      if (vs.window.activeTextEditor === editor) {
        await Promise.resolve(
          vs.commands.executeCommand("workbench.action.editorDictation.stop"),
        ).catch(() => {});
        if (!doc.isDirty)
          await vs.commands.executeCommand(
            "workbench.action.closeActiveEditor",
          );
      }
    }
  } finally {
    recording = false;
  }
}
