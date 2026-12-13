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
      assert.equal(el("send").textContent, language === "zh" ? "发送" : "Send");
      el("text").value = "draft";
      el("sessions").value = "abc";
      el("sessions").onchange();
      reply("abc");
      assert.equal(el("text").value, "");
      assert.equal(w.document.querySelector("img"), null);
      el("text").value = "hello";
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
