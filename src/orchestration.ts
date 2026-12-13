import { randomUUID } from "node:crypto";
import {
  choices,
  changeAgent,
  canChange,
  controls,
  verifyExtras,
  Extras,
} from "./modelControls";

export type Route = { provider: string; model: string };
export type Policy = {
  mode: "off" | "auto" | "inherit" | "custom";
  routes: Record<string, Route>;
};
export const roles = [
  "research",
  "implementation",
  "review",
  "second opinion",
] as const;
export const defaultPolicy: Policy = { mode: "off", routes: {} };
export function delegationPrompt(text: string, policy: Policy) {
  if (policy.mode === "off") return text;
  const instruction =
    policy.mode === "auto"
      ? "Choose an available provider/model for each relevant task."
      : policy.mode === "inherit"
        ? "Use your current provider and model for every child."
        : roles
            .map((role) => {
              const r = policy.routes[role];
              return (
                role +
                ": " +
                (r
                  ? r.provider + "/" + r.model
                  : "inherit your provider and model")
              );
            })
            .join("\n");
  return (
    text +
    "\n\n[Paseo delegation preference for this turn]\nIf delegation helps and the task permits it, use Paseo create_agent with an explicit provider/model. " +
    instruction +
    "\nDo not escalate permissions. Share only the necessary task context. If unavailable, do the work yourself. Summarize results in this chat."
  );
}
export type Action =
  | { kind: "controls"; cwd: string; provider: string; model?: string }
  | { kind: "extras"; provider: string; model?: string; values: Extras }
  | {
      kind: "start";
      cwd: string;
      workspace?: string;
      provider: string;
      model?: string;
      mode: string;
      thinking?: string;
      values: Extras;
      text: string;
    }
  | { kind: "children" }
  | { kind: "activity"; child: string; native: boolean }
  | ({
      kind: "next" | "delegate";
      values?: Extras;
      source: string;
      sourceModel?: string | null;
      mode: string;
      thinking?: string;
      text: string;
      title?: string;
    } & Route);

const parentLabel = "paseo.parent-agent-id";
function summary(a: any, native: boolean) {
  const u = a.lastUsage || {};
  return {
    id: a.id,
    native,
    title: a.title || a.description || a.id,
    provider: a.provider,
    model: a.model,
    status: a.status,
    started: a.createdAt,
    updated: a.updatedAt,
    subtitle: a.subtitle,
    input: u.inputTokens,
    output: u.outputTokens,
    used: u.contextWindowUsedTokens,
    max: u.contextWindowMaxTokens,
    cost: u.totalCostUsd,
    permissions: a.pendingPermissions?.length,
  };
}
export async function perform(driver: any, api: any, id: string, op: Action) {
  if (op.kind === "controls" || op.kind === "start") {
    const config = {
      cwd: op.cwd,
      provider: op.provider,
      model: op.model || undefined,
    };
    const available = await driver.listProviderControls(config);
    if (op.kind === "controls") return { controls: controls(available) };
    verifyExtras(available, op.values);
    const created = await driver.createAgent({
      ...config,
      workspaceId: op.workspace,
      initialPrompt: op.text,
      providerOptions: op.values,
      modeId: op.mode,
      thinkingOptionId: op.thinking || undefined,
      idempotencyKey: randomUUID(),
    });
    return { created: created.id };
  }
  const a = (await driver.fetchAgent({ agentId: id }))?.agent;
  if (!a || a.id !== id) throw Error("Session unavailable");
  if (op.kind === "extras") {
    if (
      !canChange(a) ||
      op.provider !== a.provider ||
      (op.model || null) !== (a.model || null)
    )
      throw Error("Session changed");
    verifyExtras(a, op.values);
    await driver.setAgentOptions(id, op.values, {
      expectedProvider: a.provider,
    });
    return { updated: true };
  }
  if (op.kind === "children") {
    const [native, linked] = await Promise.all([
      driver.listProviderSubagents(id, { timeout: 4500 }).catch(() => null),
      driver.fetchAgents({
        filter: { labels: { [parentLabel]: id } },
        page: { limit: 100 },
      }),
    ]);
    return {
      children: [
        ...(linked.entries || [])
          .filter((x: any) => x.agent.labels?.[parentLabel] === id)
          .map((x: any) => summary(x.agent, false)),
        ...(native?.subagents || [])
          .filter((x: any) => x.parentAgentId === id)
          .map((x: any) => summary(x, true)),
      ],
      partial: !native || linked.pageInfo?.hasMore,
    };
  }
  if (op.kind === "activity") {
    const opts = { direction: "tail", limit: 35, projection: "projected" };
    let rows;
    if (op.native) {
      const p = await driver.fetchProviderSubagentTimeline(id, op.child, opts);
      if (p.parentAgentId !== id || p.subagentId !== op.child)
        throw Error("Invalid child");
      rows = p.rows;
    } else {
      const child = (await driver.fetchAgent({ agentId: op.child }))?.agent;
      if (child?.labels?.[parentLabel] !== id) throw Error("Invalid child");
      rows = (await driver.fetchAgentTimeline(op.child, opts)).entries;
    }
    return {
      lines: rows
        .filter(({ item }: any) =>
          ["user_message", "assistant_message", "tool_call", "error"].includes(
            item?.type,
          ),
        )
        .map(({ item }: any) =>
          [
            item.type,
            item.name || item.toolName,
            item.text || item.message || item.status,
          ]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 1500),
        ),
    };
  }
  if (
    a.provider !== op.source ||
    (a.model ?? null) !== (op.sourceModel ?? null) ||
    a.archivedAt ||
    !op.text.trim() ||
    op.text.length > 20000
  )
    throw Error("Session changed");
  const [models, modes] = await Promise.all([
    api.providers.listModels(op.provider),
    api.providers.listModes(op.provider),
  ]);
  const list = choices(models.models);
  const model = list.find((x) => x.id === op.model);
  if (
    !model ||
    !modes.modes.some((x: any) => x.id === op.mode) ||
    (op.thinking && !model.thinking.some((x: any) => x.id === op.thinking))
  )
    throw Error("Unavailable settings");
  if (op.values)
    verifyExtras(
      await driver.listProviderControls({
        provider: op.provider,
        model: op.model,
        cwd: a.cwd,
      }),
      op.values,
    );
  const target = {
    providerOptions: op.values,
    provider: op.provider,
    model: op.model,
    modeId: op.mode,
    thinkingOptionId: op.thinking || undefined,
  };
  if (op.kind === "delegate") {
    const child = await driver.createAgent({
      ...target,
      callerAgentId: id,
      cwd: a.cwd,
      workspaceId: a.workspaceId,
      title: op.title,
      initialPrompt: op.text,
      idempotencyKey: randomUUID(),
    });
    return { created: child.id };
  }
  if (op.kind !== "next" || !canChange(a)) throw Error("Session busy");
  if (op.provider !== a.provider) {
    const receipt = await driver.switchAgentProvider(id, {
      ...target,
      text: op.text,
      activeTurnBehavior: "queue",
      messageId: randomUUID(),
    });
    return { sent: true, queued: receipt.deliveryStatus === "queued" };
  }
  if (a.currentModeId !== op.mode)
    await driver.setAgentMode(id, op.mode, { expectedProvider: a.provider });
  if (a.model !== op.model)
    await changeAgent(driver, id, a, list, {
      field: "model",
      provider: a.provider,
      model: a.model,
      value: op.model,
    });
  const fresh = (await driver.fetchAgent({ agentId: id }))?.agent;
  if (
    !canChange(fresh) ||
    fresh.provider !== a.provider ||
    fresh.currentModeId !== op.mode ||
    fresh.model !== op.model
  )
    throw Error("Model changed");
  if (
    model.thinking.length &&
    (fresh.thinkingOptionId || "") !== (op.thinking || "")
  )
    await changeAgent(driver, id, fresh, list, {
      field: "thinking",
      provider: a.provider,
      model: op.model,
      value: op.thinking || "",
    });
  if (op.values)
    await driver.setAgentOptions(id, op.values, {
      expectedProvider: op.provider,
    });
  const receipt = await driver.sendMessage(id, op.text, {
    activeTurnBehavior: "queue",
  });
  return { sent: true, queued: receipt.deliveryStatus === "queued" };
}
