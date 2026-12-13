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
  window.acquireVsCodeApi = () => ({
    postMessage: (m) => (window.sent ||= []).push(m),
  });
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
    { provider: "claude", label: "Claude" },
    { provider: "antigravity", label: "Antigravity" },
  ],
  folder: "/project",
  host: "compute",
  id: "",
};
const options = {
  modes: [{ id: "auto-review", label: "Auto-review" }],
  models: [
    {
      id: "m1",
      label: "GPT-5.5",
      isDefault: true,
      thinking: [
        { id: "medium", label: "Medium", isDefault: true },
        { id: "high", label: "High" },
      ],
    },
  ],
  mode: "auto-review",
  model: "m1",
  thinking: "high",
  effectiveThinking: "high",
  max: 1000000,
  used: 52300,
};
await send(data);
await send({ catalog: "codex", options });
await verify("start");
assert.equal(await p.locator("#effort").count(), 0);
assert.match(await p.innerText("#choose"), /GPT 5.5/);
assert.equal(
  await p.locator("#choose svg").getAttribute("data-vendor"),
  "openai",
);
const promptHeight = async () =>
  (await p.locator("#text").boundingBox()).height;
const initialHeight = await promptHeight();
assert.ok(initialHeight < 46);
await p.fill("#text", "First\nSecond\nThird");
assert.ok((await promptHeight()) > initialHeight + 30);
await p.fill("#text", "");
assert.equal(await promptHeight(), initialHeight);
await p.fill("#text", "keep my draft");
await send({ ...data, manual: false });
assert.equal(await p.inputValue("#text"), "keep my draft");
assert.equal(await p.inputValue("#model"), "m1");
await p.fill("#text", "");
p.setDefaultTimeout(3500);
await p.click("#choose");
await p.hover('[data-provider="claude"]');
assert.equal(
  await p.getAttribute('[data-provider="codex"]', "aria-pressed"),
  "true",
);
await p.focus('[data-provider="claude"]');
assert.equal(
  await p.getAttribute('[data-provider="claude"]', "aria-pressed"),
  "false",
);
await p.click('[data-provider="claude"]');
assert.equal(await p.evaluate(() => window.sent.at(-1).preview), true);
await send({
  catalog: "claude",
  preview: true,
  options: {
    modes: [{ id: "default", label: "Default" }],
    models: ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"].map((label) => ({
      id: label,
      label,
    })),
  },
});
assert.equal(await p.inputValue("#provider"), "codex");
await verify("picker");
await p.click("#choose span:first-of-type");
assert.ok(await p.isHidden("#picker"));
await p.click("#choose .vendorLogo");
await p.click('[data-provider="claude"]');
assert.ok(
  await p.evaluate(
    () =>
      document.getElementById("picker").getBoundingClientRect().bottom <=
      document.getElementById("text").getBoundingClientRect().top,
  ),
);
await p.fill("#modelQuery", "son");
assert.equal(await p.locator("#families button").count(), 1);
await p.click("#families button");
assert.equal(await p.inputValue("#provider"), "claude");
assert.equal(await p.inputValue("#model"), "Sonnet 5.5");
assert.equal(await p.inputValue("#mode"), "default");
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
await p.click("#bookmark");
assert.equal(await p.evaluate(() => window.sent.at(-1).type), "bookmark");
await send({ bookmarks: ["x"] });
assert.equal(await p.getAttribute("#bookmark", "aria-pressed"), "true");
await p.click("#workerTitle");
await send({
  id: "x",
  children: [
    {
      id: "child",
      provider: "codex",
      title: "Inspect tests",
      model: "GPT-5.5",
      status: "idle",
      used: 1350,
      max: 32000,
      input: 1120,
      output: 230,
      started: "2026-01-01T10:00:00Z",
      updated: "2026-01-01T10:00:12Z",
    },
  ],
});
await p.click("#jobs summary");
await p.waitForFunction(() => window.sent.at(-1).type === "activity");
await send({
  id: "x",
  child: "child",
  native: false,
  lines: ["Read · src/parse.ts", "No test covers empty files."],
});
assert.match(await p.innerText("#jobs"), /No test/);
await verify("workers");
await p.click("#workerTitle");
await send({
  ...data,
  id: "x",
  meta: {
    ...options,
    provider: "claude",
    lastReplyAt: new Date(Date.now() - 65000).toISOString(),
    model: "opus",
    models: [
      {
        id: "opus",
        label: "Opus 5.5",
        description: "For complex work and everyday tasks",
        thinking: ["low", "medium", "high", "xhigh", "max"].map((id) => ({
          id,
          label: id[0].toUpperCase() + id.slice(1),
        })),
      },
      { id: "fable", label: "Fable 5.2", description: "For demanding tasks" },
      { id: "sonnet", label: "Sonnet 5.5", description: "For everyday tasks" },
      { id: "haiku", label: "Haiku 5.5", description: "For quick answers" },
    ],
    modes: [
      {
        id: "default",
        label: "Manual",
        description: "Ask before edits and most commands",
      },
      {
        id: "edit",
        label: "Accept edits",
        description: "Apply edits without asking",
      },
      { id: "plan", label: "Plan", description: "Explore before editing" },
      {
        id: "auto-review",
        label: "Auto",
        description: "Review actions automatically",
      },
    ],
    controls: [
      { key: "fast_mode", label: "Fast", type: "toggle", value: false },
      { key: "ultracode", label: "Ultracode", type: "toggle", value: true },
    ],
  },
});
await p.click("#permission");
await verify("mode");
assert.equal(await p.innerText("#modeName"), "Auto");
assert.equal(await p.innerText("#cache"), "≈4m");
assert.ok(await p.isVisible("#strength"));
assert.ok(await p.isVisible("#switches"));
assert.ok(
  (await p.locator("#options").boundingBox()).width <
    (await p.locator("#compose").boundingBox()).width,
);
await p.click("#choose #level");
assert.ok(await p.isHidden("#modes"));
assert.ok(await p.isVisible("#strength"));
assert.ok(
  await p.isVisible(
    '#picker #switches button[aria-label="Ultracode"][aria-checked="true"]',
  ),
);
await verify("effort");
for (const width of [260, 320, 460]) {
  await p.setViewportSize({ width, height: 600 });
  assert.ok(
    await p.evaluate(() => {
      const bar = document.querySelector("#toolbar");
      return (
        bar.scrollWidth <= bar.clientWidth &&
        document.querySelector("#choose span:first-of-type").clientWidth > 18
      );
    }),
  );
}
await p.setViewportSize({ width: 345, height: 720 });
assert.equal(
  await p.evaluate(
    () => getComputedStyle(document.getElementById("cache")).display,
  ),
  "flex",
);
await p.click('#switches button[aria-label="Fast"]');
assert.equal(await p.evaluate(() => window.sent.at(-1).extras.fast_mode), true);
await send({ ...data, id: "x", meta: options });

assert.ok(await p.isHidden("#cache"));
await send({
  ...data,
  id: "x",
  meta: {
    ...options,
    controls: [
      {
        key: "service_tier",
        type: "select",
        label: "Speed",
        value: "default",
        choices: ["Default", "Flex", "Priority"].map((label) => ({
          label,
          value: label.toLowerCase(),
        })),
      },
    ],
  },
});
await p.click("#choose");
assert.equal(await p.locator("#switches select").count(), 0);
await verify("speed");
for (const width of [260, 320, 460]) {
  await p.setViewportSize({ width, height: 600 });
  const inline = await p.evaluate(() => {
    const r = document.querySelector(".speed");
    const center = (el) => {
      const b = el.getBoundingClientRect();
      return b.top + b.height / 2;
    };
    return [...r.querySelectorAll("span,button")].every(
      (el) =>
        Math.abs(center(el) - center(r)) < 2 &&
        el.scrollWidth <= el.clientWidth + 1,
    );
  });
  assert.ok(inline, "Speed must fit in one row at " + width);
}
await p.setViewportSize({ width: 345, height: 720 });
await p.click('#switches button[title="Priority"]');
assert.equal(
  await p.evaluate(() => window.sent.at(-1).extras.service_tier),
  "priority",
);
await send({ ...data, id: "x", meta: options });
assert.match(await p.innerText(".assistant strong"), /GPT 5.5/);
await p.click("#choose");
assert.equal(await p.locator("#vendors button").count(), 3);
await p.keyboard.press("Escape");
assert.ok(await p.isHidden("#picker"));
await send({ id: "x", activity: "running" });
await p.click("#choose");
await p.hover('[data-provider="claude"]');
assert.equal(
  await p.getAttribute('[data-provider="codex"]', "aria-pressed"),
  "true",
);
await p.focus('[data-provider="claude"]');
assert.equal(
  await p.getAttribute('[data-provider="claude"]', "aria-pressed"),
  "false",
);
await p.click('[data-provider="claude"]');
await send({
  catalog: "claude",
  preview: true,
  options: {
    models: [{ id: "opus", label: "Opus" }],
    modes: [{ id: "default", label: "Manual" }],
  },
});
await p.click("#families button");
assert.ok(await p.isVisible("#pendingModel"));
assert.equal(await p.getAttribute("#send", "data-action"), "stop");
await send({ ...data, id: "x", manual: false, meta: options });
assert.equal(await p.innerText("#choose"), "Opus");
await p.fill("#text", "continue");
await p.click("#send");
assert.deepEqual(await p.evaluate(() => window.sent.at(-1).next), {
  source: "codex",
  sourceModel: "m1",
  provider: "claude",
  model: "opus",
});
await send({ cancelled: true });
assert.equal(await p.inputValue("#text"), "continue");
await p.click("#pendingModel");
await p.fill("#text", "");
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
assert.equal(await p.locator("#messages details[open]").count(), 0);
await p.click("#fold");
assert.equal(await p.locator("#messages details[open]").count(), 4);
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
  assert.ok(
    await p.evaluate(() => {
      const row = document.getElementById("toolbar");
      const children = [...row.children].filter((x) => x.offsetWidth);
      return (
        row.scrollWidth <= row.clientWidth &&
        children.every(
          (x) =>
            Math.abs(
              x.getBoundingClientRect().top +
                x.offsetHeight / 2 -
                row.getBoundingClientRect().top -
                row.offsetHeight / 2,
            ) < 2,
        )
      );
    }),
  );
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
await p.setViewportSize({ width: 320, height: 640 });
await send({ ...data, id: "x", reset: true, meta: options });
assert.equal(await p.inputValue("#thinking"), "high");
assert.equal(
  await p.locator("#arc").getAttribute("stroke-dasharray"),
  "5.23 100",
);
const batch = Array.from({ length: 80 }, (_, i) => ({
  role: "user",
  text: "line " + i,
}));
await send({ id: "x", stream: batch });
await p.evaluate(() => {
  window.sent = [];
  document.querySelector("#messages").scrollTop = 40;
});
await p.waitForFunction(
  () => window.sent.some((m) => m.type === "older"),
  null,
  { timeout: 2500 },
);
const first = p.locator("#messages article").first();
const y = (await first.boundingBox()).y;
await p.dispatchEvent("#messages", "wheel", { deltaY: -40 });
await send({ id: "x", older: batch.slice(0, 25), more: false });
assert.ok(
  Math.abs((await p.locator("#messages article").nth(25).boundingBox()).y - y) <
    1,
);
await p.evaluate(() => (document.querySelector("#messages").scrollTop = 0));
await p.dispatchEvent("#messages", "wheel", { deltaY: -40 });
assert.equal(
  await p.evaluate(() => window.sent.filter((m) => m.type === "older").length),
  1,
);
await p.click("#choose");
await p.click('#strength button[title="Medium"]');
assert.equal(await p.evaluate(() => window.sent.at(-1).thinking), "medium");
await send({
  ...data,
  id: "x",
  manual: true,
  meta: {
    ...options,
    models: [{ ...options.models[0], label: "Claude Opus 5.5 (1M context)" }],
  },
});
await p.setViewportSize({ width: 260, height: 500 });
assert.ok(
  await p.evaluate(
    () =>
      document.querySelector("#toolbar").scrollWidth <=
      document.querySelector("#toolbar").clientWidth,
  ),
);
await send({
  ...data,
  id: "x",
  meta: {
    ...options,
    max: undefined,
    used: undefined,
    models: [{ ...options.models[0], max: 128000 }],
  },
});
assert.equal(await p.getAttribute("#meter", "data-unknown"), "true");
assert.match(await p.getAttribute("#meter", "title"), /model limit/);
await send({
  ...data,
  id: "x",
  meta: {
    ...options,
    provider: "claude",
    lastReplyAt: new Date(Date.now() - 360000).toISOString(),
  },
});
assert.ok(await p.isHidden("#cache"));
await p.click("#settings");
await p.selectOption("#cacheWindow", "60");
await p.click("#close");
assert.ok(await p.isVisible("#cache"));
await p.click("#settings");
await p.selectOption("#cacheWindow", "0");
await p.click("#close");
assert.ok(await p.isHidden("#cache"));
await p.click("#rename");
assert.deepEqual(
  await p.evaluate(() => [window.sent.at(-1).type, window.sent.at(-1).id]),
  ["rename", "x"],
);
await send({
  ...data,
  id: "x",
  manual: true,
  agents: [{ ...data.agents[0], status: "closed" }],
  meta: {
    ...options,
    models: [
      ...options.models,
      { id: "gpt-5.5-codex", label: "GPT-5.5-Codex" },
    ],
  },
});
await p.click("#choose");
assert.match(await p.innerText("#families button:last-child"), /GPT 5.5 Codex/);
await p.click("#families button:last-child");
assert.deepEqual(
  await p.evaluate(() => [window.sent.at(-1).type, window.sent.at(-1).model]),
  ["model", "gpt-5.5-codex"],
);
await b.close();
