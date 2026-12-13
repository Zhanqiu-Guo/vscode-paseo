const { test } = require("node:test");
const assert = require("node:assert/strict");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { JSDOM } = require("jsdom");
const { PaseoClient, executable } = require("../out/paseoClient");
const folder = join(homedir(), "demo");
test("queries exact project by default and expands home", async () => {
  const c = new PaseoClient(async () =>
    JSON.stringify([
      { id: "a", cwd: "~/demo" },
      { id: "b", cwd: "~/demo2" },
    ]),
  );
  assert.deepEqual(
    (await c.list(folder, false)).map((a) => a.id),
    ["a"],
  );
  assert.equal((await c.list(folder, true)).length, 2);
});
test("passes prompt as one literal argument, queues follow-ups", async () => {
  const calls = [];
  const c = new PaseoClient(async (a) => {
    calls.push(a);
    return '{"agentId":"a"}';
  });
  const text = "--help; $(echo 1)\nnext";
  assert.equal(await c.send(folder, "", "claude", text), "a");
  await c.send(folder, "a", "", text);
  assert.deepEqual(calls, [
    [
      "run",
      "--json",
      "--no-wait",
      "--cwd",
      folder,
      "--provider",
      "claude",
      "--",
      text,
    ],
    ["send", "--no-wait", "--behavior", "queue", "a", "--", text],
  ]);
});
test("rejects untrusted executable paths, option-like ids and invalid prompts", async () => {
  const c = new PaseoClient(async () => assert.fail());
  assert.throws(() => executable("./paseo"));
  assert.throws(() => c.logs("--help"));
  await assert.rejects(c.send(folder, "", "unknown", "test"), /provider/);
  await assert.rejects(c.send(folder, "", "codex", " ".repeat(20)), /prompt/);
});
test("malformed CLI result never becomes a new session", async () => {
  const c = new PaseoClient(async () => "{}");
  await assert.rejects(c.send(folder, "", "codex", "test"), /session ID/);
  await assert.rejects(c.list(folder, false), /Invalid session/);
});
for (const language of ["en", "zh"])
  test(
    "webview " +
      language +
      " preserves drafts and renders untrusted logs as text",
    () => {
      const html = require("fs")
        .readFileSync("webview/panel.html", "utf8")
        .replaceAll("LANGUAGE", language);
      const calls = [];
      const { window: w } = new JSDOM(html, {
        runScripts: "dangerously",
        beforeParse(w) {
          w.acquireVsCodeApi = () => ({ postMessage: (m) => calls.push(m) });
        },
      });
      const el = (id) => w.document.getElementById(id);
      const reply = (id) =>
        w.dispatchEvent(
          new w.MessageEvent("message", {
            data: {
              id,
              folder,
              agents: [{ id: "abc", name: "<b>hi</b>" }],
              log: "<img src=x onerror=alert(1)>",
            },
          }),
        );
      assert.equal(calls[0].type, "refresh");
      reply("");
      assert.equal(
        el("send").getAttribute("aria-label"),
        language === "zh" ? "发送" : "Send",
      );
      el("text").value = "draft";
      el("sessions").value = "abc";
      el("sessions").onchange();
      reply("abc");
      assert.equal(el("text").value, "");
      assert.equal(w.document.querySelector("img"), null);
      el("text").value = "hello";
      el("text").oninput();
      el("send").click();
      assert.equal(calls.at(-1).id, "abc");
      reply("");
      assert.equal(el("text").value, "draft");
      w.close();
    },
  );
test("stop and review only the exact permission on the chosen session", async () => {
  const calls = [];
  const row = {
    name: "Read",
    description: "README.md",
    agentId: "a",
    id: "req:21",
  };
  let rows = [row, { ...row, agentId: "b" }];
  const c = new PaseoClient(async (args) => {
    calls.push(args);
    return JSON.stringify(rows);
  });
  const [request] = await c.permissions("a");
  await c.decide("a", request, true);
  assert.deepEqual(calls.at(-1), ["permit", "allow", "a", "req:21", "--json"]);
  await c.decide("a", request, false);
  assert.deepEqual(calls.at(-1), ["permit", "deny", "a", "req:21", "--json"]);
  rows = [row, { ...row, id: "req:212" }];
  await assert.rejects(c.decide("a", request, true), /changed/);
  rows = [{ ...row, description: "different" }];
  await assert.rejects(c.decide("a", request, true), /changed/);
  rows = [];
  await assert.rejects(c.decide("a", request, true), /changed/);
  await c.stop("a");
  assert.deepEqual(calls.at(-1), ["stop", "a"]);
  await assert.rejects(c.stop("--all"));
});
test("streamed markdown highlights code and blocks active content and stale output", () => {
  const fs = require("node:fs");
  const html = fs
    .readFileSync("webview/panel.html", "utf8")
    .replace("/*RENDER*/", () => fs.readFileSync("out/render.js", "utf8"));
  const calls = [];
  const { window: w } = new JSDOM(html, {
    runScripts: "dangerously",
    beforeParse(w) {
      w.acquireVsCodeApi = () => ({ postMessage: (m) => calls.push(m) });
    },
  });
  const send = (data) =>
    w.dispatchEvent(new w.MessageEvent("message", { data }));
  const el = (id) => w.document.getElementById(id);
  send({
    agents: [{ id: "a", name: "a" }],
    id: "a",
    folder,
    permissions: [{ id: "req1", name: "Read", description: "<img src=x>" }],
  });
  send({ id: "other", stream: [{ role: "user", text: "stale" }] });
  send({
    id: "a",
    stream: [
      { role: "assistant", text: "**hel" },
      {
        role: "assistant",
        text: "lo**\n\n```js\nconst a=3\n```\n\n<img src=x> ![x](https://example.com) [link](https://example.com)",
      },
    ],
  });
  assert.equal(el("messages").querySelector("p strong").textContent, "hello");
  assert.ok(el("messages").querySelector(".hljs-keyword"));
  assert.equal(w.document.querySelector("img, a"), null);
  assert.ok(!el("messages").textContent.includes("stale"));
  el("requests").querySelector("button").click();
  assert.equal(calls.at(-1).request, "req1");
  w.close();
});
test("follow handles chunked JSON and unicode and shuts down without retrying", async () => {
  const fs = require("node:fs"),
    os = require("node:os");
  const { follow } = require("../out/paseoClient");
  const dir = fs.mkdtempSync(join(os.tmpdir(), "paseo-test-"));
  const file = join(dir, "paseo");
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
 const output=Buffer.from(JSON.stringify({type:'assistant_message',text:'你好'})+'\\n')
 process.stdout.write(output.subarray(0,-5))
 setTimeout(()=>process.stdout.write(output.subarray(-5)),20)
 setTimeout(()=>process.exit(),500)`,
    { mode: 0o700 },
  );
  try {
    const entry = await new Promise((resolve, reject) => {
      const close = follow(
        file,
        "abc",
        (e) => {
          close();
          resolve(e);
        },
        () => reject(Error("stream failed")),
      );
    });
    assert.equal(entry.text, "你好");
  } finally {
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
});
test("extension connects the built webview, switches sessions and releases its stream", async () => {
  const Module = require("node:module");
  const original = Module._load;
  const client = require("../out/paseoClient");
  const { follow, runner } = client;
  let incoming,
    closed = false,
    emit,
    dispose,
    visible;
  const events = [];
  const vscode = {
    env: { language: "zh-cn" },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: folder } }],
      onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
      getConfiguration: () => ({ get: () => "" }),
    },
  };
  const view = {
    visible: true,
    onDidDispose: (fn) => (dispose = fn),
    onDidChangeVisibility: (fn) => (visible = fn),
    webview: {
      onDidReceiveMessage: (fn) => (incoming = fn),
      postMessage: (m) => events.push(m),
    },
  };
  try {
    Module._load = function (n, ...args) {
      return n === "vscode" ? vscode : original.call(this, n, ...args);
    };
    const { Sidebar } = require("../out/sidebarProvider");
    Module._load = original;
    client.runner = () => async (args) =>
      JSON.stringify(
        args[0] === "ls"
          ? [{ id: "abc", name: "Example", cwd: folder, status: "running" }]
          : [],
      );
    client.follow = (setting, id, receive) => {
      emit = receive;
      return () => (closed = true);
    };
    const panel = new Sidebar(process.cwd());
    panel.resolveWebviewView(view);
    assert.ok(view.webview.html.includes('lang="zh"'));
    assert.ok(!view.webview.html.includes("/*RENDER*/"));
    incoming({ type: "refresh" });
    incoming({ type: "select", id: "abc" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(events.at(-1).id, "abc");
    emit({ role: "assistant", text: "Hello" });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(events.at(-1).stream[0].text, "Hello");
    view.visible = false;
    visible();
    assert.ok(closed);
  } finally {
    dispose?.();
    Module._load = original;
    client.follow = follow;
    client.runner = runner;
  }
});
test("native provider discovery and explicit Auto in a matched worktree", async () => {
  const calls = [];
  const c = new PaseoClient(async (a) => {
    calls.push(a);
    if (a[0] === "provider")
      return JSON.stringify([
        {
          provider: "antigravity",
          label: "Antigravity",
          status: "available",
          enabled: "Enabled",
        },
        { provider: "other", enabled: "Disabled", status: "available" },
      ]);
    if (a[0] === "workspace")
      return JSON.stringify([
        { cwd: folder + "-backup", workspaceId: "other" },
        { cwd: folder, workspaceId: "exact" },
      ]);
    return '{"id":"a"}';
  });
  const providers = await c.providers();
  assert.deepEqual(
    providers.map((p) => p.provider),
    ["antigravity"],
  );
  const workspace = await c.workspace(folder);
  assert.equal(workspace, "exact");
  await c.send(folder, "", "antigravity", "test", {
    workspace,
    mode: "auto",
    model: "chosen",
    allowed: ["antigravity"],
  });
  assert.deepEqual(calls.at(-1), [
    "run",
    "--json",
    "--no-wait",
    "--workspace",
    "exact",
    "--provider",
    "antigravity",
    "--model",
    "chosen",
    "--mode",
    "auto",
    "--",
    "test",
  ]);
  await c.mode("a", "auto-review");
  assert.deepEqual(calls.at(-1), [
    "agent",
    "mode",
    "a",
    "auto-review",
    "--json",
  ]);
});
test("usage projection excludes account and icon, preserves zero and missing values", async () => {
  const c = new PaseoClient(async () =>
    JSON.stringify([
      {
        account: "private",
        icon: "private",
        report: { windows: [{ usedPct: 0 }, {}] },
      },
    ]),
  );
  const [r] = await c.usage();
  assert.ok(!JSON.stringify(r).includes("private"));
  assert.equal(r.windows[0].usedPct, 0);
  assert.equal(r.windows[1].usedPct, undefined);
});
test("line navigation stays inside the workspace, including symlinks", () => {
  const fs = require("node:fs"),
    { locate } = require("../out/files");
  const dir = fs.mkdtempSync(join(require("node:os").tmpdir(), "paseo-links-"));
  try {
    fs.writeFileSync(join(dir, "a.ts"), "hello");
    fs.symlinkSync(__filename, join(dir, "outside.ts"));
    assert.equal(locate(dir, "a.ts#L2-L5").line, 2);
    assert.equal(locate(dir, "a.ts:8:3").line, 8);
    assert.equal(locate(dir, "outside.ts"), undefined);
    assert.equal(locate(dir, __filename), undefined);
  } finally {
    for (const f of ["a.ts", "outside.ts"]) fs.unlinkSync(join(dir, f));
    fs.rmdirSync(dir);
  }
});
test("history, mode defaults, account and context display, file and line references", () => {
  const html = require("fs")
    .readFileSync("webview/panel.html", "utf8")
    .replaceAll("LANGUAGE", "zh")
    .replace("/*RENDER*/", () =>
      require("fs").readFileSync("out/render.js", "utf8"),
    );
  const calls = [];
  const { window: w } = new JSDOM(html, {
    runScripts: "dangerously",
    beforeParse(w) {
      w.acquireVsCodeApi = () => ({ postMessage: (m) => calls.push(m) });
    },
  });
  const send = (data) =>
    w.dispatchEvent(new w.MessageEvent("message", { data }));
  const el = (id) => w.document.getElementById(id);
  const start = {
    id: "",
    folder,
    agents: [{ id: "a", name: "Readme", cwd: folder }],
    providers: [
      {
        provider: "antigravity",
        label: "Antigravity",
        defaultMode: "full-access",
      },
    ],
  };
  send(start);
  send({
    catalog: "antigravity",
    options: {
      modes: [
        { id: "full-access", label: "Full access" },
        { id: "default", label: "Default" },
        { id: "auto", label: "Auto" },
      ],
    },
  });
  assert.equal(el("mode").value, "default");
  el("mode").value = "auto";
  el("mode").onchange();
  send({ mention: "src/main.ts#L3" });
  assert.match(el("text").value, /@src\/main.ts#L3/);
  el("send").click();
  assert.equal(calls.at(-1).mode, "auto");
  send({ ...start, id: "a", meta: { used: 100, max: 200 } });
  assert.match(el("meter").textContent, /50.0%/);
  send({
    id: "a",
    stream: [{ role: "assistant", text: "[main](src/main.ts#L3)" }],
  });
  w.document.querySelector(".file").click();
  assert.equal(calls.at(-1).text, "src/main.ts#L3");
  el("history").click();
  el("search").value = "missing";
  el("search").oninput();
  assert.ok(!el("results").querySelector("button"));
  el("usage").click();
  send({
    usage: [
      {
        label: "Codex",
        windows: [{ label: "Weekly", usedPct: 0 }],
        balances: [],
      },
    ],
  });
  assert.match(el("stats").textContent, /Weekly.*0%/);
  w.close();
});
test("one composer action follows the selected agent, preserves a draft and never stops on Enter", () => {
  const sent = [];
  const { window: w } = new JSDOM(
    require("fs").readFileSync("webview/panel.html", "utf8"),
    {
      runScripts: "dangerously",
      beforeParse(w) {
        w.acquireVsCodeApi = () => ({ postMessage: (m) => sent.push(m) });
      },
    },
  );
  const el = (id) => w.document.getElementById(id);
  const receive = (data) =>
    w.dispatchEvent(new w.MessageEvent("message", { data }));
  const state = (status) =>
    receive({ agents: [{ id: "a", status, name: "Demo" }], id: "a", folder });
  state("idle");
  assert.equal(el("stop"), null);
  const button = el("send");
  assert.equal(button.dataset.action, "send");
  assert.ok(button.disabled);
  el("text").value = "follow up";
  el("text").oninput();
  assert.ok(!button.disabled);
  receive({ id: "other", activity: "running" });
  assert.equal(button.dataset.action, "send");
  receive({ id: "a", activity: "running" });
  assert.equal(button.dataset.action, "stop");
  const count = sent.length;
  el("text").dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }),
  );
  assert.equal(sent.length, count);
  button.click();
  assert.equal(sent.at(-1).type, "stop");
  assert.equal(sent.at(-1).text, "");
  state("idle");
  assert.equal(button.dataset.action, "send");
  assert.equal(el("text").value, "follow up");
  button.click();
  assert.equal(sent.at(-1).type, "send");
  w.close();
});
test("timeline tool groups merge updates, preserve expanded rows and escape output", () => {
  const { entry } = require("../out/paseoClient");
  const { window: w } = new JSDOM(
    require("fs").readFileSync("webview/panel.html", "utf8"),
    {
      runScripts: "dangerously",
      beforeParse(w) {
        w.acquireVsCodeApi = () => ({ postMessage() {} });
      },
    },
  );
  const receive = (data) =>
    w.dispatchEvent(new w.MessageEvent("message", { data }));
  const emit = (...items) =>
    receive({ id: "a", stream: items.map((i) => entry(JSON.stringify(i))) });
  const doc = w.document;
  receive({
    id: "a",
    agents: [{ id: "a", name: "Demo", status: "running" }],
    folder,
  });
  const read = {
    type: "tool_call",
    name: "Read",
    callId: "1",
    detail: { type: "read", filePath: "app.ts", content: "<img src=x>" },
    status: "running",
  };
  emit(read);
  const row = doc.querySelector(".call");
  row.open = true;
  emit(
    { ...read, status: "completed" },
    {
      type: "tool_call",
      callId: "2",
      name: "Bash",
      status: "failed",
      detail: {
        type: "shell",
        command: "npm test",
        output: "1 failed",
        exitCode: 1,
      },
      error: "Test failed",
    },
    { ...read, callId: "3", status: "canceled" },
  );
  assert.equal(doc.querySelectorAll(".call").length, 3);
  assert.equal(doc.querySelectorAll(".tool").length, 1);
  assert.equal(row.open, true);
  assert.equal(row.dataset.status, "completed");
  assert.equal(doc.querySelector("img"), null);
  assert.match(
    doc.querySelector(".call[data-status=failed] pre").textContent,
    /1 failed/,
  );
  assert.equal(doc.querySelectorAll(".state[data-state=canceled]").length, 1);
  const fold = doc.getElementById("fold");
  fold.click();
  assert.equal(doc.querySelectorAll("details[open]").length, 0);
  fold.click();
  assert.equal(doc.querySelectorAll("details[open]").length, 4);
  emit({ type: "user_message", text: "continue" }, { ...read, callId: "4" });
  assert.equal(doc.querySelectorAll(".tool").length, 2);
  assert.ok(
    entry(JSON.stringify({ ...read, detail: { output: "a".repeat(50000) } }))
      .detail.length < 33000,
  );
  w.close();
});

test("history joins overlapping pages once and stops at the start", async () => {
  const { History } = require("../out/history");
  const history = new History();
  const items = Array.from({ length: 8 }, (_, i) => ({
    role: "user",
    text: String(i),
  }));
  items.slice(3, 6).forEach((x) => history.observe(x));
  const seen = [];
  const fetch = async (c) => {
    seen.push(c);
    if (!c) return { items: items.slice(4), cursor: "four" };
    if (c === "four") return { items: items.slice(1, 4), cursor: "one" };
    return { items: items.slice(0, 1), cursor: null };
  };
  const page = history.older(fetch);
  assert.equal(await history.older(fetch), undefined);
  assert.deepEqual(await page, { older: items.slice(1, 3), more: true });
  assert.deepEqual(await history.older(fetch), {
    older: items.slice(0, 1),
    more: false,
  });
  assert.deepEqual(await history.older(fetch), { older: [], more: false });
  assert.deepEqual(seen, [undefined, "four", "one"]);
});
test("history retries from the same cursor after a stale response", async () => {
  const { History } = require("../out/history");
  const h = new History(),
    a = { role: "user", text: "a" };
  h.observe(a);
  await h.older(async () => ({
    items: [{ ...a, text: "earlier" }, a],
    cursor: "x",
  }));
  await assert.rejects(
    h.older(async (cursor) => ({ items: [], cursor })),
    /Stale/,
  );
  await h.older(async (cursor) => {
    assert.equal(cursor, "x");
    return { items: [], cursor: null };
  });
});
test("model and thinking changes check session state and provider options", async () => {
  const { choices, changeAgent } = require("../out/modelControls");
  const events = [];
  const driver = {
    setAgentModel: (...a) => events.push(a),
    setAgentThinkingOption: (...a) => events.push(a),
  };
  const models = choices([
    { id: "a", thinkingOptions: [{ id: "low" }] },
    { id: "b" },
    { id: "c", isSelectable: false },
  ]);
  const current = {
    id: "agent",
    provider: "codex",
    model: "a",
    status: "idle",
  };
  const change = (field, value, patch = {}) =>
    changeAgent(driver, "agent", { ...current, ...patch }, models, {
      field,
      value,
      model: "a",
      provider: "codex",
    });
  await change("model", "b");
  await change("thinking", "low");
  await change("thinking", "");
  for (const patch of [
    { id: "other" },
    { provider: "other" },
    { status: "running" },
    { model: "b" },
  ])
    await assert.rejects(change("model", "b", patch));
  await assert.rejects(change("model", "c"));
  await assert.rejects(change("thinking", "high"));
  assert.deepEqual(
    events,
    ["b", "low", null].map((v) => ["agent", v, { expectedProvider: "codex" }]),
  );
});

test("rename submits the trimmed display name as one CLI argument", async () => {
  const calls = [];
  const client = new PaseoClient(async (args) => {
    calls.push(args);
    return "{}";
  });
  await client.rename("session-1", "  Review & tests  ");
  await assert.rejects(client.rename("session-1", "  "));
  await assert.rejects(client.rename("--other", "name"));
  assert.deepEqual(calls, [
    ["agent", "update", "session-1", "--name", "Review & tests", "--json"],
  ]);
});
