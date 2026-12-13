export type Change = {
  field: "model" | "thinking";
  value: string;
  provider: string;
  model?: string;
};
export function choices(rows: any[]) {
  return rows
    .filter((m) => m.isSelectable !== false)
    .map((m) => ({
      id: m.id,
      label: m.label || m.id,
      description: m.description,
      max: m.contextWindowMaxTokens,
      isDefault: !!m.isDefault,
      thinking: (m.thinkingOptions || []).map((o: any) => ({
        id: o.id,
        label: o.label || o.id,
        isDefault: !!o.isDefault,
      })),
    }));
}
export function canChange(a: any) {
  return (
    !!a &&
    ["closed", "idle"].includes(a.status) &&
    !a.activeTurn &&
    !a.nextTurnPending &&
    !a.pendingPermissions?.length &&
    !a.archivedAt
  );
}
export async function changeAgent(
  driver: any,
  id: string,
  current: any,
  models: ReturnType<typeof choices>,
  change: Change,
) {
  if (
    !current ||
    current.id !== id ||
    current.provider !== change.provider ||
    (current.model ?? null) !== (change.model ?? null) ||
    !canChange(current)
  )
    throw Error("Session changed or busy");
  const expected = { expectedProvider: current.provider };
  if (change.field === "model") {
    if (!models.some((m) => m.id === change.value))
      throw Error("Unknown model");
    await driver.setAgentModel(id, change.value, expected);
  } else if (change.field === "thinking") {
    const model = models.find((m) =>
      current.model ? m.id === current.model : m.isDefault,
    );
    if (
      !model?.thinking.length ||
      (change.value && !model.thinking.some((o: any) => o.id === change.value))
    )
      throw Error("Unsupported thinking level");
    await driver.setAgentThinkingOption(id, change.value || null, expected);
  } else throw Error("Invalid control");
}

export type Extras = Record<string, string | boolean>;
export function controls(data: any) {
  return (data.controls || [])
    .filter((c: any) =>
      ["fast_mode", "service_tier", "ultracode", "ultrafast"].includes(c.key),
    )
    .map((c: any) => ({
      key: c.key,
      label: c.label,
      type: c.type,
      description: c.description,
      choices: c.choices,
      value:
        data.options?.[c.key] ??
        c.defaultValue ??
        (c.type === "toggle" ? false : "default"),
    }));
}
export function verifyExtras(data: any, values: Extras) {
  for (const [key, value] of Object.entries(values)) {
    const c = controls(data).find((x: any) => x.key === key);
    if (
      !c ||
      !(c.type === "toggle"
        ? typeof value === "boolean"
        : c.choices?.some((x: any) => x.value === value))
    )
      throw Error("Unsupported model option");
  }
}
