const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  perform,
  delegationPrompt,
  defaultPolicy,
} = require("../out/orchestration");
const { changeAgent, choices } = require("../out/modelControls");
const models = [
  { id: "old" },
  { id: "new", thinkingOptions: [{ id: "high" }] },
];
const api = {
  providers: {
    listModels: async () => ({ models }),
    listModes: async () => ({ modes: [{ id: "default" }] }),
  },
};
const task = {
  kind: "next",
  source: "claude",
  sourceModel: "old",
  provider: "codex",
  model: "new",
  thinking: "high",
  text: "Continue",
  mode: "default",
};
function fixture() {
  const agent = {
    id: "parent",
    model: "old",
    provider: "claude",
    status: "closed",
    cwd: "/repo",
    workspaceId: "w",
    currentModeId: "default",
    controls: [{ type: "toggle", key: "ultracode" }],
  };
  const calls = [];
  const driver = {
    fetchAgent: async () => ({ agent: { ...agent } }),
    switchAgentProvider: async (...args) => {
      calls.push(args);
      return {};
    },
    createAgent: async (opts) => {
      calls.push(opts);
      return { id: "child" };
    },
    setAgentModel: async (id, model) => {
      agent.model = model;
      calls.push(model);
    },
    setAgentThinkingOption: async (id, value) => calls.push(value),
    setAgentOptions: async (id, values) => calls.push(values),
    sendMessage: async (id, text) => {
      calls.push(text);
      return {};
    },
    listProviderControls: async () => agent,
  };
  return {
    driver,
    agent,
    calls,
    run: (op) => perform(driver, api, "parent", op),
  };
}
test("closed sessions allow model changes without permitting running or pending turns", async () => {
  const { agent, driver, calls } = fixture();
  const change = () =>
    changeAgent(driver, "parent", agent, choices(models), {
      model: agent.model,
      provider: "claude",
      field: "model",
      value: "new",
    });
  await change();
  agent.status = "running";
  await assert.rejects(change());
  agent.status = "idle";
  agent.pendingPermissions = [{}];
  await assert.rejects(change());
  assert.deepEqual(calls, ["new"]);
});
test("handoff sends exactly one switch request with the original session and prompt", async () => {
  const { run, calls } = fixture();
  assert.equal((await run(task)).sent, true);
  assert.equal(calls.length, 1);
  const [id, request] = calls[0];
  assert.equal(id, "parent");
  assert.equal(request.provider, "codex");
  assert.equal(request.model, "new");
  assert.equal(request.modeId, "default");
  assert.equal(request.thinkingOptionId, "high");
  assert.equal(request.text, "Continue");
  assert.equal(request.activeTurnBehavior, "queue");
});
test("failed or stale switches never retry the prompt on either provider", async () => {
  const { run, driver, calls, agent } = fixture();
  for (const fields of [
    { source: "wrong" },
    { sourceModel: "stale" },
    { mode: "bypass" },
    { model: "gone" },
    { thinking: "invalid" },
  ])
    await assert.rejects(run({ ...task, ...fields }));
  agent.status = "running";
  await assert.rejects(run(task));
  agent.status = "idle";
  driver.switchAgentProvider = async () => {
    throw Error("unknown result");
  };
  await assert.rejects(run(task));
  assert.deepEqual(calls, []);
});
test("same provider deferred choice applies before sending", async () => {
  const { run, calls } = fixture();
  await run({ ...task, provider: "claude", values: { ultracode: true } });
  assert.deepEqual(calls, ["new", "high", { ultracode: true }, "Continue"]);
});
test("delegated children use the parent workspace and explicit target", async () => {
  const { run, calls } = fixture();
  assert.deepEqual(await run({ ...task, kind: "delegate" }), {
    created: "child",
  });
  const child = calls[0];
  assert.equal(child.callerAgentId, "parent");
  assert.equal(child.workspaceId, "w");
  assert.equal(child.cwd, "/repo");
  assert.equal(child.provider, "codex");
  assert.equal(child.initialPrompt, "Continue");
});
test("routing is opt-in and custom rules do not leak into other modes", () => {
  assert.equal(delegationPrompt("test", defaultPolicy), "test");
  const routes = { review: { provider: "codex", model: "new" } };
  assert.match(
    delegationPrompt("run", { mode: "custom", routes }),
    /review: codex\/new/,
  );
  for (const mode of ["auto", "inherit"])
    assert.doesNotMatch(
      delegationPrompt("run", { mode, routes }),
      /codex\/new/,
    );
});
test("validate toggles and speed tiers before session changes or creation", async () => {
  const { run, agent, calls } = fixture();
  const op = {
    kind: "extras",
    provider: "claude",
    model: "old",
    values: { ultracode: true },
  };
  await run(op);
  for (const values of [
    { ultracode: "yes" },
    { fast_mode: true },
    { service_tier: "priority" },
  ])
    await assert.rejects(run({ ...op, values }));
  agent.controls = [
    { key: "service_tier", type: "select", choices: [{ value: "priority" }] },
  ];
  await run({
    ...op,
    kind: "start",
    values: { service_tier: "priority" },
    cwd: "/repo",
    text: "hello",
    mode: "default",
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].providerOptions, { service_tier: "priority" });
});
test("visible child activity is scoped to this parent", async () => {
  const { driver, run } = fixture();
  driver.listProviderSubagents = async () => ({
    subagents: [
      { id: "n", parentAgentId: "parent" },
      { id: "foreign", parentAgentId: "other" },
    ],
  });
  driver.fetchAgents = async () => ({
    entries: [
      {
        agent: {
          id: "c",
          labels: { "paseo.parent-agent-id": "parent" },
          lastUsage: { inputTokens: 20 },
        },
      },
      { agent: { id: "other" } },
    ],
  });
  const { children } = await run({ kind: "children" });
  assert.deepEqual(
    children.map((c) => c.id),
    ["c", "n"],
  );
  assert.equal(children[0].input, 20);
  await assert.rejects(
    run({ kind: "activity", child: "other", native: false }),
    /Invalid child/,
  );
});
