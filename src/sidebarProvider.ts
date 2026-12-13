import { defaultPolicy, delegationPrompt, Policy } from "./orchestration";
import { configure, delegate } from "./delegation";
import { History } from "./history";
import { manage, dictate, ScheduleDraft } from "./features";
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
  thinking?: string;
  force?: boolean;
  preview?: boolean;
  extras?: import("./modelControls").Extras;
  child?: string;
  native?: boolean;
  next?: {
    provider: string;
    model: string;
    source: string;
    sourceModel?: string | null;
  };
};
function validateModel(meta: Meta, m: Message) {
  const model = meta.models?.find((x) =>
    m.model ? x.id === m.model : x.isDefault,
  );
  if (m.model && !model) throw Error("Invalid model");
  if (m.thinking && !model?.thinking?.some((t) => t.id === m.thinking))
    throw Error("Invalid thinking level");
}
export class Sidebar implements vs.WebviewViewProvider, vs.Disposable {
  private cleanups = new Set<() => void>();
  dispose() {
    for (const close of this.cleanups) close();
  }
  constructor(
    private root: string,
    private local?: vs.Memento,
    private global?: vs.Memento,
  ) {}
  private get policy() {
    return this.local?.get<Policy>("delegation") || defaultPolicy;
  }
  private get bookmarks() {
    return this.global?.get<string[]>("bookmarks." + hostname()) || [];
  }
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
      history = new History();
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
    let history = new History();
    function connect(setting: string) {
      const connected = (history = new History());
      const target = id;
      let entries: Entry[] = [];
      let needsReview = false;
      watch = follow(
        setting,
        target,
        (e) => {
          retry = 2000;
          if (connected !== history) return;
          connected.observe(e);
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
          "extras",
          "rename",
          "send",
          "poll",
          "stop",
          "allow",
          "deny",
          "mode",
          "model",
          "thinking",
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
        if (["scope", "select", "refresh"].includes(m.type)) disconnect();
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
        if (
          [
            "extras",
            "rename",
            "send",
            "stop",
            "allow",
            "deny",
            "mode",
            "model",
            "thinking",
          ].includes(m.type)
        ) {
          const selected = agents.find((a) => a.id === id);
          if (m.id !== id || (!selected && (id || m.type !== "send")))
            throw Error("Session changed. Refresh first.");
          if (m.type === "extras") {
            if (!selected || !m.provider || !m.extras)
              throw Error("Select a session.");
            await client.action(setting, id, {
              kind: "extras",
              provider: m.provider,
              model: m.model,
              values: m.extras,
            });
          } else if (m.type === "rename") {
            if (!selected) throw Error("Session unavailable");
            const name = await vs.window.showInputBox({
              title: vs.env.language.startsWith("zh")
                ? "修改会话标题"
                : "Rename session",
              value: selected.name,
              validateInput: (value) =>
                value.trim()
                  ? undefined
                  : vs.env.language.startsWith("zh")
                    ? "请输入标题"
                    : "Enter a title",
            });
            if (
              name?.trim() &&
              name.trim() !== selected.name &&
              !disposed &&
              id === selected.id
            )
              await client.rename(id, name);
          } else if (m.type === "send") {
            const provider = m.provider || "";
            if (!m.text?.trim() || m.text.length > 16000)
              throw Error("Invalid prompt");
            const prompt = delegationPrompt(m.text, owner.policy);
            if (prompt.length > 16000)
              throw Error(
                "Prompt and routing preferences exceed 16,000 characters.",
              );
            if (m.next) {
              const target = m.next;
              const options = catalogs.get(target.provider);
              if (
                !id ||
                !selected ||
                !options ||
                !providers.some((p) => p.provider === target.provider) ||
                !options.modes?.some((x) => x.id === m.mode)
              )
                throw Error("Refresh models before switching.");
              validateModel(options, { ...m, model: target.model });
              if (target.provider !== target.source) {
                const zh = vs.env.language.startsWith("zh");
                const ok = zh ? "切换并发送" : "Switch and send";
                const detail = [
                  target.source + " → " + target.provider + "/" + target.model,
                  m.mode,
                  selected.cwd,
                  zh
                    ? "Paseo 会把会话上下文交给新供应商，可能终止原生子任务。交接后发送失败也可能保留新供应商。"
                    : "Paseo hands session context to the target. Native subtasks may stop. The session may stay on the target if delivery fails.",
                ].join("\n");
                if (
                  (await vs.window.showWarningMessage(
                    zh
                      ? "切换当前会话的供应商？"
                      : "Switch this session's provider?",
                    { modal: true, detail },
                    ok,
                  )) !== ok
                ) {
                  post({ cancelled: true });
                  later(20000);
                  return;
                }
              }
              await confirmMode(options, m.mode!, target.provider);
              if (disposed) return;
              const result = await client.action(setting, id, {
                kind: "next",
                values: m.extras,
                source: target.source,
                sourceModel: target.sourceModel,
                provider: target.provider,
                model: target.model,
                mode: m.mode!,
                thinking: m.thinking,
                text: prompt,
              });
              if (!result.sent) throw Error("Check session before retrying.");
              if (target.source !== target.provider) disconnect();
              post({ sent: true, queued: result.queued });
            } else {
              if (!id) {
                workspace = await client
                  .workspace(folder)
                  .catch(() => undefined);
                const meta = catalogs.get(provider);
                if (!meta || !providers.some((p) => p.provider === provider))
                  throw Error("Refresh available providers.");
                validateModel(meta, m);
                if (meta.modes?.length || m.mode)
                  await confirmMode(meta, m.mode || "", provider);
                else
                  throw Error(
                    "Approval modes unavailable. Refresh Paseo or check the local SDK.",
                  );
              }
              if (disposed) return;
              if (!id && m.extras) {
                const result = await client.action(setting, "draft", {
                  kind: "start",
                  cwd: folder,
                  workspace,
                  provider,
                  model: m.model,
                  mode: m.mode!,
                  thinking: m.thinking,
                  text: prompt,
                  values: m.extras,
                });
                if (!result.created) throw Error("Refresh before retrying.");
                id = result.created;
              } else
                id = await client.send(folder, id, provider, prompt, {
                  workspace,
                  allowed: providers.map((p) => p.provider),
                  model: m.model,
                  thinking: m.thinking,
                  mode: m.mode,
                });
              post({ sent: true });
            }
          } else if (m.type === "model" || m.type === "thinking") {
            const before = await client.metadata(setting, id);
            if (
              !before.provider ||
              !["idle", "closed"].includes(selected?.status || "") ||
              before.provider !== m.provider ||
              (before.model ?? null) !== (m.text ?? null)
            )
              throw Error("Session changed or busy. Refresh and try again.");
            if (!disposed)
              await client.change(setting, id, {
                field: m.type,
                value: (m.type === "model" ? m.model : m.thinking) || "",
                model: before.model,
                provider: before.provider,
              });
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
        if (meta?.provider) {
          let controls = catalogs.get(meta.provider);
          if (!controls) {
            controls = await client
              .metadata(setting, "provider:" + meta.provider)
              .catch(() => undefined);
            if (controls) catalogs.set(meta.provider, controls);
          }
          meta.models = controls?.models || [];
          if (!meta.modes?.length) meta.modes = controls?.modes || [];
        }
        permissions = requests;
        if (disposed) return;
        root = selected ? canonical(selected.cwd) : working;
        if (isSidebar) owner.selected = id;
        const reset = !!id && !watch && view.visible;
        post({
          agents,
          bookmarks: owner.bookmarks,
          policy: owner.policy,
          providers,
          meta,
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
        else later(providers.length ? 15000 : 5000);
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
      if (m.type === "controls") {
        if (
          !root ||
          m.id !== id ||
          !m.provider ||
          !providers.some((p) => p.provider === m.provider)
        )
          return;
        try {
          const data = await client.action(setting, "draft", {
            kind: "controls",
            provider: m.provider,
            model: m.model,
            cwd: root,
          });
          post({
            id: m.id,
            controls: data.controls,
            provider: m.provider,
            model: m.model,
          });
        } catch {
          post({
            id: m.id,
            controls: [],
            provider: m.provider,
            model: m.model,
          });
        }
        return;
      }
      if (m.type === "bookmark" && m.id && agents.some((a) => a.id === m.id)) {
        const saved = new Set(owner.bookmarks);
        if (saved.has(m.id)) saved.delete(m.id);
        else saved.add(m.id);
        await owner.global?.update("bookmarks." + hostname(), [...saved]);
        post({ bookmarks: [...saved] });
        return;
      }
      if (["policy", "delegate", "children", "activity"].includes(m.type)) {
        const parent = id,
          folder = root;
        const valid = () =>
          !!parent && parent === id && !disposed && root === folder;
        const ctx = { client, setting, providers, policy: owner.policy };
        try {
          if (m.type === "policy") {
            const policy = await configure(ctx);
            if (policy) {
              await owner.local?.update("delegation", policy);
              post({ policy });
            }
            return;
          }
          if (!valid() || m.id !== parent) return;
          if (m.type === "delegate") {
            const created = await delegate(ctx, parent, folder, valid);
            if (created && valid()) {
              post({ id: parent, created: true });
              later(1000);
            }
          } else {
            const data = await client.action(
              setting,
              parent,
              m.type === "children"
                ? { kind: "children" }
                : {
                    kind: "activity",
                    child: m.child || "",
                    native: m.native === true,
                  },
            );
            if (valid())
              post({ id: parent, child: m.child, native: m.native, ...data });
          }
        } catch (e) {
          if (m.type === "children" || m.type === "activity")
            post({
              id: parent,
              childrenError: true,
              child: m.child,
              native: m.native,
            });
          else
            void vs.window.showErrorMessage(
              e instanceof Error ? e.message : "Operation failed",
            );
        } finally {
          if (m.type === "delegate") post({ delegating: false });
        }
        return;
      }
      if (m.type === "older") {
        const target = id,
          previous = history;
        if (!target || m.id !== id) return;
        try {
          const page = await previous.older((cursor) =>
            client.page(setting, target, cursor),
          );
          if (previous === history && id === target)
            post({ id, ...(page || { older: [], more: true }) });
        } catch {
          if (previous === history && id === target)
            post({ id, older: [], more: true, pageError: true });
        }
        return;
      }
      if (["pair", "hosts", "schedules", "diff", "voice"].includes(m.type)) {
        try {
          if (!root || id !== m.id)
            throw Error("Open the correct workspace and try again.");
          if (m.type === "voice") {
            const original = id,
              folder = root;
            const text = await dictate();
            if (text && id === original && root === folder && !disposed)
              post({ dictation: text });
            else if (text)
              post({
                notice: "Session changed. Your dictation is in the editor.",
              });
            return;
          }
          let draft: ScheduleDraft | undefined;
          if (
            m.type === "schedules" &&
            !id &&
            m.text?.trim() &&
            m.provider &&
            m.mode
          ) {
            const catalog = catalogs.get(m.provider);
            if (catalog?.modes?.some((x) => x.id === m.mode)) {
              validateModel(catalog, m);
              draft = {
                text: m.text,
                provider: m.provider,
                model: m.model,
                mode: m.mode,
                thinking: m.thinking,
              };
            }
          }
          await manage(m.type, setting, root, draft);
        } catch (e) {
          void vs.window.showErrorMessage(
            e instanceof Error ? e.message : "Paseo operation failed",
          );
        }
        return;
      }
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
          post({ catalog: p, preview: m.preview, options: meta });
        } catch {
          post({ catalog: p, preview: m.preview, options: {} });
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
