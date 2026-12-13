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
      max: m.contextWindowMaxTokens,
      isDefault: !!m.isDefault,
      thinking: (m.thinkingOptions || []).map((o: any) => ({
        id: o.id,
        label: o.label || o.id,
        isDefault: !!o.isDefault,
      })),
    }));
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
    current.model !== change.model ||
    current.status !== "idle"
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
