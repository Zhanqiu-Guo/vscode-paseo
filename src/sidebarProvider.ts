import * as vs from "vscode";
import {
  PaseoClient,
  runner,
  Agent,
  follow,
  RequestInfo,
  Entry,
} from "./paseoClient";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Message = {
  type: string;
  id?: string;
  text?: string;
  provider?: string;
  all?: boolean;
  request?: string;
};
export class Sidebar implements vs.WebviewViewProvider, vs.Disposable {
  private cleanups = new Set<() => void>();
  dispose() {
    for (const close of this.cleanups) close();
  }
  constructor(private root: string) {}
  resolveWebviewView(view: vs.WebviewView) {
    const web = view.webview;
    web.options = { enableScripts: true, localResourceRoots: [] };
    let id = "",
      all = false,
      disposed = false,
      agents: Agent[] = [],
      permissions: RequestInfo[] = [];
    let retry = 2000,
      timer: NodeJS.Timeout | undefined,
      flush: NodeJS.Timeout | undefined,
      watch: (() => void) | undefined;
    let pending = Promise.resolve();
    const post = (m: object) => {
      if (!disposed) void web.postMessage(m);
    };
    function disconnect() {
      watch?.();
      watch = undefined;
      clearTimeout(flush);
      flush = undefined;
      clearTimeout(timer);
    }
    function schedule(m: Message) {
      pending = pending.then(() => update(m));
    }
    function later(ms: number) {
      clearTimeout(timer);
      if (!disposed && view.visible)
        timer = setTimeout(() => schedule({ type: "poll" }), ms);
    }
    function connect(setting: string) {
      const target = id;
      let entries: Entry[] = [];
      let needsReview = false;
      watch = follow(
        setting,
        target,
        (e) => {
          retry = 2000;
          if (e.role === "permission") needsReview = true;
          else entries.push(e);
          if (!flush)
            flush = setTimeout(() => {
              flush = undefined;
              if (target === id && entries.length)
                post({ stream: entries, id });
              entries = [];
              if (needsReview) {
                needsReview = false;
                later(350);
              }
            }, 70);
        },
        () => {
          disconnect();
          post({ offline: true });
          later(retry);
          retry = Math.min(30000, retry * 2);
        },
      );
    }
    async function update(m: Message) {
      if (
        disposed ||
        !m ||
        ![
          "select",
          "refresh",
          "scope",
          "send",
          "poll",
          "stop",
          "allow",
          "deny",
        ].includes(m.type)
      )
        return;
      if (m.type === "poll" && !view.visible) return;
      clearTimeout(timer);
      const folder = vs.workspace.workspaceFolders?.[0]?.uri.fsPath;
      const setting = vs.workspace
        .getConfiguration("paseoSidebar")
        .get<string>("executable", "");
      const client = new PaseoClient(runner(setting));
      const manual = m.type !== "poll";
      try {
        if (!folder) throw Error("Open a trusted project folder first.");
        if (["scope", "select", "refresh"].includes(m.type)) disconnect();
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
        if (["send", "stop", "allow", "deny"].includes(m.type)) {
          const selected = agents.find((a) => a.id === id);
          if (m.id !== id || (!selected && (id || m.type !== "send")))
            throw Error("Session changed. Refresh first.");
          if (m.type === "send") {
            id = await client.send(folder, id, m.provider || "", m.text || "");
            post({ sent: true });
          } else if (m.type === "stop") {
            await client.stop(id);
          } else {
            const request = permissions.find((r) => r.id === m.request);
            if (!request) throw Error("Request expired.");
            const allow = m.type === "allow";
            const zh = vs.env.language.startsWith("zh");
            const label = allow
              ? zh
                ? "允许此次请求"
                : "Allow this request"
              : zh
                ? "拒绝"
                : "Deny";
            const answer = await vs.window.showWarningMessage(
              label + " · " + request.name,
              {
                modal: true,
                detail: [
                  selected?.cwd,
                  id,
                  request.id,
                  request.description,
                  zh
                    ? "仅在明确了解操作内容时批准。"
                    : "Approve only if you understand the operation.",
                ].join("\n"),
              },
              label,
            );
            if (!disposed && answer === label)
              await client.decide(id, request, allow);
          }
        }
        agents = await client.list(folder, all);
        const selected = agents.find((a) => a.id === id);
        if (id && !selected) {
          disconnect();
          id = "";
          throw Error("Session unavailable. Refresh or check All projects.");
        }
        permissions = id ? await client.permissions(id) : [];
        if (disposed) return;
        const reset = !!id && !watch && view.visible;
        post({
          agents,
          id,
          all,
          folder: selected?.cwd || folder,
          permissions,
          reset,
          manual,
        });
        if (reset) connect(setting);
        if (!id) retry = 2000;
        if (id) later(20000);
      } catch (e) {
        post({
          error: e instanceof Error ? e.message : "Refresh failed",
          manual,
        });
        later(retry);
        retry = Math.min(30000, retry * 2);
      }
    }
    const folders = vs.workspace.onDidChangeWorkspaceFolders(() =>
      schedule({ type: "scope", all: false }),
    );
    const cleanup = () => {
      disposed = true;
      disconnect();
      folders.dispose();
      this.cleanups.delete(cleanup);
    };
    this.cleanups.add(cleanup);
    view.onDidDispose(cleanup);
    view.onDidChangeVisibility(() => {
      if (view.visible) schedule({ type: "refresh" });
      else disconnect();
    });
    web.onDidReceiveMessage(schedule);
    web.html = readFileSync(join(this.root, "webview", "panel.html"), "utf8")
      .replaceAll("NONCE", randomBytes(16).toString("hex"))
      .replaceAll("LANGUAGE", vs.env.language.startsWith("zh") ? "zh" : "en")
      .replace("/*RENDER*/", () =>
        readFileSync(join(this.root, "out", "render.js"), "utf8").replace(
          /<\/script/gi,
          "<\\/script",
        ),
      );
  }
}
