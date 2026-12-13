import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

import fs from "node:fs";
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  headless: true,
});
const p = await b.newPage({ viewport: { width: 345, height: 720 } });
p.on("pageerror", (e) => {
  console.error(e);
  process.exitCode = 1;
});
p.on("console", (e) => console.log(e.text().slice(0, 120)));
let html = fs
  .readFileSync("webview/panel.html", "utf8")
  .replaceAll("LANGUAGE", "en")
  .replaceAll("NONCE", "abcd4321")
  .replace("/*RENDER*/", () => fs.readFileSync("out/render.js", "utf8"))
  .replace(
    "</style>",
    "body{--vscode-editor-background:#1e1f23;--vscode-textCodeBlock-background:#161719;--vscode-charts-orange:#f5bf82;--vscode-focusBorder:#72a3ff;--vscode-input-background:#292b31;--vscode-textLink-foreground:#85bcff;--vscode-descriptionForeground:#abb0bf;--vscode-button-background:#458ff1;--vscode-button-foreground:white;font-family:Arial;color:#e7eaf2} </style>",
  );
await p.evaluate(() => {
  window.acquireVsCodeApi = () => ({ postMessage: (m) => console.log(m.type) });
});
await p.setContent(html);
async function verify(stage) {
  for (const theme of [
    "dark",
    "light",
    "high-contrast",
    "high-contrast-light",
  ]) {
    const info = await p.evaluate((theme) => {
      document.body.className = "vscode-" + theme;
      const lum = (rgb) =>
        rgb
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map((x) => x / 255)
          .reduce(
            (a, v, i) =>
              a +
              [0.2126, 0.7152, 0.0722][i] *
                (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
            0,
          );
      let min = 22,
        count = 0,
        fail = [];
      for (const el of document.body.querySelectorAll("*")) {
        if (
          !el.getClientRects().length ||
          (![...el.childNodes].some(
            (x) => x.nodeType === 3 && x.textContent.trim(),
          ) &&
            !el.matches("select,textarea,input,button"))
        )
          continue;
        let bg,
          ptr = el;
        while (ptr) {
          bg = getComputedStyle(ptr).backgroundColor;
          if (bg !== "rgba(0, 0, 0, 0)") break;
          ptr = ptr.parentElement;
        }
        let fg = getComputedStyle(el).color;
        if (el.placeholder && !el.value)
          fg = getComputedStyle(el, "::placeholder").color;
        const a = lum(fg),
          b = lum(bg),
          c = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        min = Math.min(min, c);
        count++;
        if (c < 4.5) fail.push([el.id, el.tagName, fg, bg]);
      }
      return { count, min: min.toFixed(2), fail };
    }, theme);
    console.log(stage, theme, JSON.stringify(info));
    assert.deepEqual(info.fail, []);
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        path: process.env.SCREENSHOTS + "/" + stage + "-" + theme + ".png",
      });
  }
}

const send = (m) =>
  p.evaluate(
    (m) => window.dispatchEvent(new MessageEvent("message", { data: m })),
    m,
  );
const data = {
  agents: [
    {
      name: "Compare test coverage",
      id: "x",
      provider: "codex",
      status: "idle",
      cwd: "/project",
      updatedAt: "2026-12-12T12:00:00Z",
    },
    {
      name: "Profile memory usage",
      id: "y",
      provider: "claude",
      status: "running",
      cwd: "/project",
    },
  ],
  providers: [
    { provider: "codex", label: "Codex", defaultMode: "auto-review" },
    { provider: "antigravity", label: "Antigravity" },
  ],
  folder: "/project",
  host: "compute",
  id: "",
};
const options = {
  modes: [{ id: "auto-review", label: "Auto-review" }],
  models: [{ id: "m1", label: "Model 1" }],
  mode: "auto-review",
  max: 1000000,
  used: 52300,
};
await send(data);
await send({ catalog: "codex", options });
await verify("start");
await send({ ...data, id: "x", meta: options });
await send({
  id: "x",
  stream: [
    { role: "user", text: "Which branch is untested?" },
    {
      role: "assistant",
      text: 'The **empty file** case in [parse.ts](src/parse.ts#L12) needs a test.\n\n```js\nexpect(parse("")).toEqual([])\n```',
    },
  ],
});
await verify("chat");
await send({ id: "x", activity: "running" });
await send({
  id: "x",
  stream: [
    {
      role: "tool",
      key: "read",
      text: "Read",
      summary: "src/parse.ts",
      detail: "export function parse(input) { … }",
      status: "completed",
    },
    {
      role: "tool",
      key: "bash",
      text: "Bash",
      summary: "npm test",
      detail: "npm test\n1 failing test · empty input\nexit: 1",
      status: "failed",
    },
    {
      role: "tool",
      key: "later",
      text: "Search",
      summary: "tests/fixtures",
      detail: "Search interrupted",
      status: "canceled",
    },
  ],
});
await p.click(".call[data-status=failed] summary");
await p.locator(".call").last().scrollIntoViewIfNeeded();
await verify("tools");
await p.click("#fold");
assert.equal(await p.locator("details[open]").count(), 0);
await p.click("#fold");
assert.equal(await p.locator("details[open]").count(), 4);
await p.click("#fold");
await send({ id: "x", activity: "idle" });

await p.click("#usage");
await send({
  usage: [
    {
      label: "Codex",
      plan: "Plus",
      windows: [
        { label: "5-hour", usedPct: 23 },
        { label: "Weekly", usedPct: 12 },
      ],
      balances: [],
    },
  ],
});
await verify("usage");
await p.click("#close");
await p.click("#history");
await verify("history");
await p.click("#settings");
await verify("settings");
await p.click("#close");
for (const width of [260, 320, 460, 920]) {
  await p.setViewportSize({ width, height: 620 });
  for (const id of ["history", "usage", "settings", "close"]) {
    await p.click("#" + id, { timeout: 1500 });
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
}
await p.evaluate(() => (document.body.className = "vscode-light"));
await p.click(".file");
await b.close();
