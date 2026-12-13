import * as vs from "vscode";
import { Policy, Route, roles } from "./orchestration";
import { PaseoClient, Provider } from "./paseoClient";
const tr = (en: string, zh: string) =>
  vs.env.language.startsWith("zh") ? zh : en;
const roleName = (role: string) =>
  tr(
    role,
    ["调研与搜索", "编写代码", "代码审查", "第二意见"][
      roles.indexOf(role as (typeof roles)[number])
    ],
  );
type Context = {
  client: PaseoClient;
  setting: string;
  providers: Provider[];
  policy: Policy;
};
async function route(ctx: Context): Promise<Route | undefined> {
  const p = await vs.window.showQuickPick(ctx.providers, {
    title: tr("Provider", "供应商"),
  });
  if (!p) return;
  const meta = await ctx.client.metadata(ctx.setting, "provider:" + p.provider);
  if (!meta.models?.length)
    throw Error(tr("No models available", "没有可用模型"));
  const m = await vs.window.showQuickPick(meta.models, { title: p.label });
  if (m) return { provider: p.provider, model: m.id };
}
export async function configure(ctx: Context): Promise<Policy | undefined> {
  const { policy } = ctx;
  const mode = await vs.window.showQuickPick(
    [
      {
        label: tr("Off", "关闭"),
        value: "off",
        description: tr("No extra instructions", "不附加调度指令"),
      },
      {
        label: "Auto",
        value: "auto",
        description: tr(
          "Let the parent choose",
          "由主模型决定是否委派及使用的模型",
        ),
      },
      {
        label: "Inherit",
        value: "inherit",
        description: tr("Request the parent model", "优先沿用主模型"),
      },
      {
        label: "Custom",
        value: "custom",
        description: tr("Choose a model per task", "按任务类型选模型"),
      },
    ] as const,
    {
      title: tr(
        "Workspace delegation · preferences added to each prompt",
        "工作区子任务调度 · 偏好将附加到每次发送的提示词",
      ),
    },
  );
  if (!mode) return;
  const routes = { ...policy.routes };
  if (mode.value === "custom") {
    while (true) {
      const task = await vs.window.showQuickPick(
        [
          ...roles.map((role) => ({
            label: roleName(role),
            role: role as string,
            description: routes[role]
              ? routes[role].provider + "/" + routes[role].model
              : "Inherit",
          })),
          { label: tr("Save rules", "保存规则"), role: "", description: "" },
        ],
        {
          title: tr(
            "Configure a task or save",
            "选择任务进行配置，完成后选择保存规则",
          ),
        },
      );
      if (!task) return;
      if (!task.role) break;
      const choice = await vs.window.showQuickPick(
        ["Provider / Model", "Inherit"],
        { title: task.label },
      );
      if (choice === "Inherit") delete routes[task.role];
      else if (choice) {
        const selected = await route(ctx);
        if (selected) routes[task.role] = selected;
      }
    }
  }
  if (mode.value !== "off") {
    const confirm = tr("Enable", "启用");
    if (
      (await vs.window.showWarningMessage(
        tr("Allow the parent to delegate work?", "允许主模型按偏好委派任务？"),
        {
          modal: true,
          detail: tr(
            "These instructions apply to messages sent from this workspace. The parent may share task context with other providers and incur charges. This does not restrict native tools.",
            "这会为此工作区发出的消息附加提示词。主模型可能将任务上下文交给其他供应商并产生费用。此偏好不能限制原生工具。",
          ),
        },
        confirm,
      )) !== confirm
    )
      return;
  }
  return { mode: mode.value, routes };
}
export async function delegate(
  ctx: Context,
  id: string,
  folder: string,
  valid: () => boolean,
) {
  const { client, setting, policy } = ctx;
  const source = await client.metadata(setting, id);
  if (!source.provider) throw Error("Refresh session first");
  const task = await vs.window.showQuickPick(
    roles.map((role) => ({ role, label: roleName(role) })),
    { title: tr("Delegate a task", "委派子任务") },
  );
  if (!task) return;
  let selected =
    policy.mode === "custom" ? policy.routes[task.role] : undefined;
  if (
    !selected &&
    (policy.mode === "inherit" || policy.mode === "custom") &&
    source.model
  )
    selected = { provider: source.provider, model: source.model };
  selected ??= await route(ctx);
  if (!selected) return;
  const meta = await client.metadata(setting, "provider:" + selected.provider);
  const model = meta.models?.find((x) => x.id === selected.model);
  if (!model || !meta.modes?.length)
    throw Error(
      tr(
        "Refresh your routing rules and check available models.",
        "请检查可用模型及调度规则。",
      ),
    );
  const mode = await vs.window.showQuickPick(meta.modes, {
    title: tr("Child approval mode", "子任务权限") + " · " + model.label,
  });
  if (!mode) return;
  const text = await vs.window.showInputBox({
    title: task.label + " · " + model.label,
    prompt: tr("Task for this child only", "仅发送给该子任务的指令"),
    ignoreFocusOut: true,
  });
  if (!text?.trim()) return;
  const ok = tr("Start child", "启动子任务");
  if (
    (await vs.window.showWarningMessage(
      tr(
        "Start a child in the same workspace? Charges may apply.",
        "在同一工作区启动子任务？可能产生费用。",
      ),
      {
        modal: true,
        detail: [
          folder,
          selected.provider + "/" + selected.model,
          mode.label,
          mode.description,
          text,
        ]
          .filter(Boolean)
          .join("\n"),
      },
      ok,
    )) !== ok ||
    !valid()
  )
    return;
  return client.action(setting, id, {
    kind: "delegate",
    source: source.provider,
    sourceModel: source.model,
    ...selected,
    mode: mode.id,
    text,
    title: task.label + " · " + text.trim().slice(0, 55),
  });
}
