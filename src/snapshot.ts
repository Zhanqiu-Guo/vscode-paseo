// Run with the user's Node and the same SDK version as the installed CLI.
// Return a minimal projection, never the entire agent or provider snapshot.
import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
async function main() {
  const [file, listen, id] = process.argv.slice(2);
  const from = createRequire(realpathSync(file));
  const { createPaseoClient } = from("@getpaseo/client");
  const socket = listen.startsWith("/");
  if (!socket && !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(listen))
    throw Error("Not local");
  const WS = from("ws");
  const url = "ws://" + (socket ? "127.0.0.1:6767" : listen) + "/ws";
  const client = createPaseoClient({
    url,
    webSocketFactory: () => new WS(socket ? "ws+unix:" + listen + ":/ws" : url),
  });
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
          models: d.models.map((x: any) => ({
            id: x.id,
            label: x.label,
            max: x.contextWindowMaxTokens,
          })),
        }),
      );
      return;
    }
    const agent = client.agents.ref(id);
    await agent.refresh();
    const a = agent.current();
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
        cost,
        mode: a.currentModeId,
        model: a.model,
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
