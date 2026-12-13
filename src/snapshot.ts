// Run with the user's Node and the same SDK version as the installed CLI.
// Return a minimal projection, never the entire agent or provider snapshot.
import { createRequire } from "node:module";
import { perform } from "./orchestration";
import { realpathSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { choices, changeAgent, controls } from "./modelControls";
async function main() {
  const [file, listen, id, patch] = process.argv.slice(2);
  const from = createRequire(realpathSync(file));
  const { createPaseoClient } = from("@getpaseo/client");
  const socket = listen.startsWith("/");
  if (!socket && !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(listen))
    throw Error("Not local");
  const WS = from("ws");
  const url = "ws://" + (socket ? "127.0.0.1:6767" : listen) + "/ws";
  const config = {
    url,
    webSocketFactory: () => new WS(socket ? "ws+unix:" + listen + ":/ws" : url),
  };
  if (patch && patch !== "page" && !patch.startsWith("page:")) {
    const { DaemonClient } = from("@getpaseo/client/internal/daemon-client");
    const { createPaseoApi } = from("@getpaseo/client");
    const driver = new DaemonClient({
      ...config,
      clientId: randomUUID(),
      clientType: "cli",
    });
    try {
      await driver.connect();
      if (patch === "action") {
        const action = JSON.parse(readFileSync(0, "utf8"));
        console.log(
          JSON.stringify(
            await perform(driver, createPaseoApi(driver), id, action),
          ),
        );
        return;
      }
      const a = (await driver.fetchAgent({ agentId: id }))?.agent;
      const models = choices(
        (await createPaseoApi(driver).providers.listModels(a.provider)).models,
      );
      await changeAgent(driver, id, a, models, JSON.parse(patch));
      console.log("ok");
    } finally {
      await driver.close();
    }
    return;
  }
  const client = createPaseoClient(config);
  try {
    await client.connect();
    if (id.startsWith("provider:")) {
      const p = id.slice(9);
      const [m, d] = await Promise.all([
        client.providers.listModes(p),
        client.providers.listModels(p).catch(() => ({ models: [] })),
      ]);
      console.log(
        JSON.stringify({
          modes: m.modes,
          models: choices(d.models),
        }),
      );
      return;
    }
    const agent = client.agents.ref(id);
    if (patch?.startsWith("page")) {
      const cursor = patch === "page" ? null : JSON.parse(patch.slice(5));
      const page = await agent.timeline.refetch({
        projection: "projected",
        direction: cursor ? "before" : "tail",
        ...(cursor ? { cursor } : {}),
        limit: 80,
      });
      if (page.staleCursor || page.reset || page.gap)
        throw Error("History changed");
      console.log(
        JSON.stringify({
          items: page.entries.map((e: any) => e.item),
          cursor: page.hasOlder ? page.startCursor : null,
        }),
      );
      return;
    }
    await agent.refresh();
    const a = agent.current();
    // The daemon does not expose cache expiry. Exclude metadata edits, tool
    // events and previous providers when estimating the last Claude reply.
    let lastReplyAt: string | undefined;
    if (
      a.provider === "claude" &&
      Date.now() - Date.parse(a.updatedAt) < 3600000
    ) {
      const page = await agent.timeline
        .refetch({ projection: "projected", direction: "tail", limit: 12 })
        .catch(() => null);
      const reply = page?.entries
        .slice()
        .reverse()
        .find((e: any) => e.item.type === "assistant_message");
      const model = reply?.item.model || reply?.item.modelId;
      if (reply?.provider === a.provider && (!model || model === a.model))
        lastReplyAt = reply.timestamp;
    }
    const {
      contextWindowUsedTokens: used,
      contextWindowMaxTokens: max,
      inputTokens: input,
      outputTokens: output,
      cachedInputTokens: cached,
      totalCostUsd: cost,
    } = a.lastUsage || {};
    console.log(
      JSON.stringify({
        used,
        max,
        input,
        output,
        cached,
        lastReplyAt,
        cost,
        controls: controls(a),
        mode: a.currentModeId,
        model: a.model,
        thinking: a.thinkingOptionId,
        effectiveThinking: a.effectiveThinkingOptionId,
        provider: a.provider,
        modes: a.availableModes,
      }),
    );
  } finally {
    await client.close();
  }
}
main().catch(() => {
  process.exitCode = 1;
});
