import { locate, canonical } from "./files";
import { hostname } from "node:os";
import * as vs from "vscode";
import {
  PaseoClient,
  runner,
  Agent,
  follow,
  RequestInfo,
  Entry,
  Provider,
  Meta,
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
  mode?: string;
  model?: string;
  force?: boolean;
  tail?: number;
};
export class Sidebar implements vs.WebviewViewProvider, vs.Disposable {
  private cleanups = new Set<() => void>();
  dispose() {
    for (const close of this.cleanups) close();
  }
  constructor(private root: string) {}
  reference: (path: string) => void = (p) => this.waiting.push(p);
  private waiting: string[] = [];
  selected = "";
  resolveWebviewView(view: vs.WebviewView) {
    this.mount(view, true);
  }
  mount(view: vs.WebviewView | vs.WebviewPanel, isSidebar = false) {
    const owner = this;
    const web = view.webview;
    web.options = { enableScripts: true, localResourceRoots: [] };
    let id = isSidebar ? "" : this.selected,
      all = !!id,
      disposed = false,
      agents: Agent[] = [],
      permissions: RequestInfo[] = [];
    let retry = 2000,
      timer: NodeJS.Timeout | undefined,
      flush: NodeJS.Timeout | undefined,
      watch: (() => void) | undefined;
    let root = "",
      chosen = "",
      workspace: string | undefined;
    const roots = () =>
      vs.workspace.workspaceFolders?.map((f) => canonical(f.uri.fsPath)) || [];
    function insert(path: string) {
      if (!root) {
        owner.waiting.push(path);
        return;
      }
      const file = locate(root, path);
      if (!file) {
        post({ notice: "Choose a file inside this workspace." });
        return;
      }
      post({
        mention: file.path + (path.match(/#L[0-9]+(?:-L[0-9]+)?$/)?.[0] || ""),
      });
    }
    if (isSidebar) this.reference = insert;
    let pending = Promise.resolve();
    let providers: Provider[] = [],
      tail = 80,
      settingsKey = "";
    const catalogs = new Map<string, Meta>();
    async function confirmMode(meta: Meta, mode: string, provider: string) {
      const option = meta.modes?.find((x) => x.id === mode);
      if (!option) throw Error("Refresh the provider modes and try again.");
      if (
        option.permissionTier !== "dangerous" &&
        !/full|bypass|unrestricted/i.test(mode) &&
        !(provider === "antigravity" && mode === "auto")
      )
        return;
      const ok = vs.env.language.startsWith("zh") ? "确认切换" : "Confirm mode";
      if (
        (await vs.window.showWarningMessage(
          provider + " · " + option.label,
          { modal: true, detail: option.description || mode },
          ok,
        )) !== ok
      )
        throw Error("Mode change cancelled.");
    }

    const post = (m: object) => {
      if (!disposed) void web.postMessage(m);
    };
    let statusTimer: NodeJS.Timeout | undefined;
    // Cheap status-only refreshes between full metadata refreshes.
    function checkStatus(target: string, setting: string, delay: number) {
      if (statusTimer || !view.visible || disposed) return;
      const stream = watch;
      statusTimer = setTimeout(async () => {
        let running = false;
        if (!stream || stream !== watch || id !== target || disposed) return;
        try {
          const rows = await new PaseoClient(runner(setting)).list(root, true);
          if (stream !== watch || id !== target || disposed) return;
          const next = rows.find((a) => a.id === target);
          const old = agents.find((a) => a.id === target);
          if (!next || !old) return;
          if (next.status !== old.status) {
            old.status = next.status;
            post({ id: target, activity: next.status });
            if (next.status !== "running") later(300);
          }
          running = next.status === "running";
        } catch {
          /* Regular refresh handles connection failures. */
        } finally {
          if (stream === watch) {
            statusTimer = undefined;
            if (running) checkStatus(target, setting, 1500);
          }
        }
      }, delay);
    }
    function disconnect() {
      clearTimeout(statusTimer);
      statusTimer = undefined;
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
              if (target === id && entries.length) {
                post({ stream: entries, id });
                checkStatus(target, setting, 650);
              }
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
        tail,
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
          "mode",
          "history",
        ].includes(m.type)
      )
        return;
      if (m.type === "poll" && !view.visible) return;
      clearTimeout(timer);
      const folders = roots();
      const folder = folders.includes(chosen) ? chosen : folders[0];
      const setting = vs.workspace
        .getConfiguration("paseoSidebar")
        .get<string>("executable", "");
      const client = new PaseoClient(runner(setting));
      const manual = m.type !== "poll";
      try {
        if (!folder) throw Error("Open a trusted project folder first.");
        if (["scope", "select", "refresh", "history"].includes(m.type))
          disconnect();
        if (m.type === "select" || m.type === "scope") tail = 80;
        if (m.type === "history" && id && id === m.id)
          tail = Math.min(640, tail * 2);
        if (m.type === "scope" && m.text && folders.includes(m.text)) {
          chosen = m.text;
          root = m.text;
          workspace = undefined;
        }
        if (
          m.type === "refresh" ||
          settingsKey !== setting ||
          !providers.length
        ) {
          settingsKey = setting;
          catalogs.clear();
          providers = await client.providers().catch(() => []);
        }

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
        if (["send", "stop", "allow", "deny", "mode"].includes(m.type)) {
          const selected = agents.find((a) => a.id === id);
          if (m.id !== id || (!selected && (id || m.type !== "send")))
            throw Error("Session changed. Refresh first.");
          if (m.type === "send") {
            const provider = m.provider || "";
            if (!id) {
              workspace = await client.workspace(folder).catch(() => undefined);
              const meta = catalogs.get(provider);
              if (!meta || !providers.some((p) => p.provider === provider))
                throw Error("Refresh available providers.");
              if (m.model && !meta.models?.some((x) => x.id === m.model))
                throw Error("Invalid model");
              if (meta.modes?.length || m.mode)
                await confirmMode(meta, m.mode || "", provider);
              else
                throw Error(
                  "Approval modes unavailable. Refresh Paseo or check the local SDK.",
                );
            }
            if (disposed) return;
            id = await client.send(folder, id, provider, m.text || "", {
              workspace,
              allowed: providers.map((p) => p.provider),
              model: m.model,
              mode: m.mode,
            });
            post({ sent: true });
          } else if (m.type === "mode") {
            const meta = await client.metadata(setting, id);
            await confirmMode(
              meta,
              m.mode || "",
              meta.provider || selected!.provider.split("/")[0],
            );
            if (!disposed) await client.mode(id, m.mode!);
          } else if (m.type === "stop") {
            if (selected?.status === "running") await client.stop(id);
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
        const working = folders.includes(chosen) ? chosen : folder;
        agents = await client.list(working, all);
        const selected = agents.find((a) => a.id === id);
        if (id && !selected) {
          disconnect();
          id = "";
          throw Error("Session unavailable. Refresh or check All projects.");
        }
        const [requests, meta] = id
          ? await Promise.all([
              client.permissions(id),
              client.metadata(setting, id).catch(() => null),
            ])
          : [[], null];
        permissions = requests;
        if (disposed) return;
        root = selected ? canonical(selected.cwd) : working;
        if (isSidebar) owner.selected = id;
        const reset = !!id && !watch && view.visible;
        post({
          agents,
          providers,
          meta,
          tail,
          id,
          all,
          folder: root,
          folders,
          working,
          host: hostname(),
          permissions,
          reset,
          manual,
        });
        if (isSidebar) for (const path of owner.waiting.splice(0)) insert(path);
        if (reset) connect(setting);
        if (!id) retry = 2000;
        if (
          id &&
          (selected?.status === "running" ||
            m.type === "send" ||
            m.type === "stop")
        )
          checkStatus(id, setting, 400);
        if (id) later(20000);
        else if (!providers.length) later(5000);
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
      if (isSidebar) this.reference = (p) => this.waiting.push(p);
      disconnect();
      folders.dispose();
      this.cleanups.delete(cleanup);
    };
    this.cleanups.add(cleanup);
    view.onDidDispose(cleanup);
    const visibility = () => {
      if (view.visible) schedule({ type: "refresh" });
      else disconnect();
    };
    if ("onDidChangeVisibility" in view) view.onDidChangeVisibility(visibility);
    else view.onDidChangeViewState(visibility);
    web.onDidReceiveMessage(async (m: Message) => {
      if (!m) return;
      if (m.type === "tab") {
        void vs.commands.executeCommand("paseoSidebar.openTab");
        return;
      }
      if (m.type === "pick") {
        const picked = await vs.window.showOpenDialog({
          defaultUri: vs.Uri.file(root),
          canSelectMany: true,
          canSelectFolders: false,
        });
        for (const uri of picked || []) insert(uri.fsPath);
        return;
      }
      if (m.type === "drop" && typeof m.text === "string") {
        for (const raw of m.text.split(/\r?\n/).slice(0, 12)) {
          if (!raw || raw.startsWith("#")) continue;
          try {
            insert(
              /^(file|vscode-remote):/.test(raw)
                ? vs.Uri.parse(raw).fsPath
                : raw,
            );
          } catch {
            post({ notice: "Invalid file reference" });
          }
        }
        return;
      }
      if (m.type === "open" && typeof m.text === "string") {
        const file = locate(root, m.text);
        if (!file) {
          post({ notice: "File missing or outside the workspace." });
          return;
        }
        const document = await vs.workspace.openTextDocument(
          vs.Uri.file(file.target),
        );
        const n = Math.max(
          0,
          Math.min(document.lineCount - 1, (file.line || 1) - 1),
        );
        await vs.window.showTextDocument(document, {
          selection: new vs.Range(n, 0, n, 0),
          viewColumn: isSidebar ? vs.ViewColumn.Active : vs.ViewColumn.Beside,
        });
        return;
      }
      if (m.type === "settings") {
        void vs.commands.executeCommand(
          "workbench.action.openSettings",
          "@ext:zhanqiu-guo.vscode-paseo",
        );
        return;
      }
      const setting = vs.workspace
        .getConfiguration("paseoSidebar")
        .get<string>("executable", "");
      const client = new PaseoClient(runner(setting));
      if (m.type === "usage") {
        try {
          post({ usage: await client.usage(m.force === true) });
        } catch {
          post({ usage: null });
        }
        return;
      }
      if (m.type === "catalog") {
        const p = m.provider || "";
        if (!providers.some((x) => x.provider === p)) return;
        try {
          const meta =
            catalogs.get(p) ||
            (await client.metadata(setting, "provider:" + p));
          catalogs.set(p, meta);
          post({ catalog: p, options: meta });
        } catch {
          post({ catalog: p, options: {} });
        }
        return;
      }
      schedule(m);
    });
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
