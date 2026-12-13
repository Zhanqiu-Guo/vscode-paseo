import * as vs from "vscode";
import { PaseoClient, runner, Agent } from "./paseoClient";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export class Sidebar implements vs.WebviewViewProvider {
  constructor(private root: string) {}
  resolveWebviewView(view: vs.WebviewView) {
    const web = view.webview;
    web.options = { enableScripts: true, localResourceRoots: [] };
    let id = "",
      all = false,
      disposed = false,
      timer: NodeJS.Timeout | undefined,
      agents: Agent[] = [];
    let pending = Promise.resolve();
    const post = (m: object) => {
      if (!disposed) void web.postMessage(m);
    };
    async function update(m: {
      type: string;
      id?: string;
      text?: string;
      provider?: string;
      all?: boolean;
    }) {
      if (
        disposed ||
        !m ||
        !["select", "refresh", "scope", "send", "poll"].includes(m.type)
      )
        return;
      clearTimeout(timer);
      const folder = vs.workspace.workspaceFolders?.[0]?.uri.fsPath;
      const client = new PaseoClient(
        runner(
          vs.workspace
            .getConfiguration("paseoSidebar")
            .get<string>("executable", ""),
        ),
      );
      try {
        if (!folder) throw Error("Open a trusted project folder first.");
        if (m.type === "scope") {
          all = m.all === true;
          id = "";
          agents = [];
        }
        if (m.type === "select") {
          if (m.id && !agents.some((a) => a.id === m.id))
            throw Error("Unknown session");
          id = m.id || "";
        }
        if (m.type === "send") {
          if (m.id !== id || (id && !agents.some((a) => a.id === id)))
            throw Error("Session changed. Refresh before sending.");
          id = await client.send(folder, id, m.provider || "", m.text || "");
          post({ sent: true });
        }
        agents = await client.list(folder, all);
        const selected = agents.find((a) => a.id === id);
        if (id && !selected) {
          id = "";
          post({
            error:
              "Session unavailable in this scope. Refresh or check All projects.",
          });
          return;
        }
        const log = id ? await client.logs(id) : "";
        post({ agents, id, all, folder: selected?.cwd || folder, log });
        if (id && view.visible && !disposed)
          timer = setTimeout(
            () => schedule({ type: "poll" }),
            selected?.status === "running" || m.type === "send" ? 3000 : 15000,
          );
      } catch (e) {
        post({ error: e instanceof Error ? e.message : "Refresh failed" });
      }
    }
    function schedule(m: Parameters<typeof update>[0]) {
      pending = pending.then(() => update(m));
    }
    view.onDidDispose(() => {
      disposed = true;
      clearTimeout(timer);
      folders.dispose();
    });
    const folders = vs.workspace.onDidChangeWorkspaceFolders(() =>
      schedule({ type: "scope", all: false }),
    );
    view.onDidChangeVisibility(() => {
      if (view.visible) schedule({ type: "refresh" });
      else clearTimeout(timer);
    });
    web.onDidReceiveMessage(schedule);
    web.html = readFileSync(join(this.root, "webview", "panel.html"), "utf8")
      .replaceAll("NONCE", randomBytes(16).toString("hex"))
      .replaceAll("LANGUAGE", vs.env.language.startsWith("zh") ? "zh" : "en");
  }
}
