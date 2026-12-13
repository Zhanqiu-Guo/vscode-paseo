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
