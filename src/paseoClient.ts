import { canonical } from "./files";
import { existsSync } from "node:fs";
export type Provider = { provider: string; label: string; defaultMode: string };
export type Choice = {
  thinking?: Choice[];
  isDefault?: boolean;
  id: string;
  label: string;
  description?: string;
  permissionTier?: string;
  max?: number;
};
export type Meta = {
  thinking?: string;
  effectiveThinking?: string;
  model?: string;
  mode?: string;
  provider?: string;
  modes?: Choice[];
  models?: Choice[];
  used?: number;
  max?: number;
};
import { spawn, execFile } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, delimiter, dirname } from "node:path";
import { promisify } from "node:util";

export type Agent = {
  id: string;
  name: string;
  provider: string;
  status: string;
  cwd: string;
  updatedAt?: string;
};
export type Execute = (args: string[]) => Promise<string>;

export function executable(setting: string) {
  if (setting && !isAbsolute(setting))
    throw Error("paseoSidebar.executable must be an absolute path.");
  return setting || "paseo";
}
export function runner(setting: string): Execute {
  return async (args) => {
    const { file, home, env } = environment(setting);
    try {
      const result = await promisify(execFile)(file, args, {
        cwd: home,
        timeout: 45000,
        maxBuffer: 8 * 1024 * 1024,
        env,
      });
      return result.stdout.trim();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "EACCES")
        throw Error(
          "Cannot launch Paseo. Check paseoSidebar.executable on the extension host.",
        );
      // Node's default error message includes the full prompt.
      throw Error(
        "Paseo command failed. Check paseo status and the session before retrying.",
      );
    }
  };
}
function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9][\w.-]*$/.test(id);
}
function json(raw: string) {
  try {
    return JSON.parse(raw);
  } catch {
    throw Error("Unexpected CLI output. Check the Paseo version.");
  }
}
export class PaseoClient {
  constructor(private execute: Execute) {}
  async list(folder: string, all: boolean): Promise<Agent[]> {
    const rows = json(await this.execute(["ls", "--global", "--json"]));
    if (!Array.isArray(rows)) throw Error("Invalid session list");
    return rows
      .filter(
        (a) =>
          a &&
          validId(a.id) &&
          typeof a.cwd === "string" &&
          (all || canonical(a.cwd) === canonical(folder)),
      )
      .map(({ id, name, provider, status, cwd, updatedAt }) => ({
        id,
        name: name && name !== "-" ? name : id.slice(0, 8),
        provider,
        status,
        updatedAt,
        cwd,
      }));
  }
  async rename(id: string, title: string) {
    const name = title.trim();
    if (!validId(id) || !name || /[\r\n\0]/.test(name))
      throw Error("Invalid session or title");
    await this.execute(["agent", "update", id, "--name", name, "--json"]);
  }
  async send(
    folder: string,
    id: string,
    provider: string,
    text: string,
    options?: {
      workspace?: string;
      thinking?: string;
      model?: string;
      mode?: string;
      allowed: string[];
    },
  ) {
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 16000 ||
      text.includes("\0")
    )
      throw Error("Invalid prompt");
    if (id) {
      if (!validId(id)) throw Error("Invalid session");
      await this.execute([
        "send",
        "--no-wait",
        "--behavior",
        "queue",
        id,
        "--",
        text,
      ]);
      return id;
    }
    if (
      !isAbsolute(folder) ||
      !validId(provider) ||
      !(options?.allowed ?? ["codex", "claude", "antigravity"]).includes(
        provider,
      )
    )
      throw Error("Select a folder and provider");
    const result = json(
      await this.execute([
        "run",
        "--json",
        "--no-wait",
        ...(options?.workspace
          ? ["--workspace", options.workspace]
          : ["--cwd", folder]),
        "--provider",
        provider,
        ...(options?.thinking ? ["--thinking", options.thinking] : []),
        ...(options?.model ? ["--model", options.model] : []),
        ...(options?.mode ? ["--mode", options.mode] : []),
        "--",
        text,
      ]),
    );
    const created = result?.agentId || result?.id;
    if (!validId(created))
      throw Error("No session ID returned. Refresh before retrying.");
    return created;
  }
  async permissions(id: string): Promise<RequestInfo[]> {
    if (!validId(id)) throw Error("Invalid session");
    const rows = json(await this.execute(["permit", "ls", "--json"]));
    if (!Array.isArray(rows)) throw Error("Invalid permission list");
    return rows
      .filter(
        (r) =>
          r?.agentId === id &&
          typeof r.id === "string" &&
          /^[a-z0-9_][a-z0-9_.:-]*$/i.test(r.id),
      )
      .map(({ id, name, description }) => ({
        id,
        name: String(name),
        description: String(description || "-"),
      }));
  }
  async decide(id: string, request: RequestInfo, allow: boolean) {
    const matches = (await this.permissions(id)).filter((r) =>
      r.id.startsWith(request.id),
    );
    if (
      matches.length !== 1 ||
      JSON.stringify(matches[0]) !== JSON.stringify(request)
    )
      throw Error("Request changed. Refresh and review it again.");
    await this.execute([
      "permit",
      allow ? "allow" : "deny",
      id,
      request.id,
      "--json",
    ]);
  }
  async stop(id: string) {
    if (!validId(id)) throw Error("Invalid session");
    await this.execute(["stop", id]);
  }
  async workspace(folder: string) {
    const rows = json(await this.execute(["workspace", "ls", "--json"]));
    const matches = rows.filter(
      (r: any) =>
        typeof r.cwd === "string" &&
        canonical(r.cwd) === canonical(folder) &&
        validId(r.workspaceId) &&
        !r.background,
    );
    return matches.length === 1 ? matches[0].workspaceId : undefined;
  }
  async providers(): Promise<Provider[]> {
    const rows = json(await this.execute(["provider", "ls", "--json"]));
    return rows
      .filter(
        (p: Provider & { status: string; enabled: string }) =>
          validId(p.provider) &&
          p.enabled === "Enabled" &&
          p.status === "available",
      )
      .map(({ provider, label, defaultMode }: Provider) => ({
        provider,
        label,
        defaultMode,
      }));
  }
  async usage(refresh = false) {
    const rows = json(
      await this.execute([
        "usage",
        "--json",
        ...(refresh ? ["--refresh"] : []),
      ]),
    );
    return rows.map(({ sourceLabel, fetchedAt, report }: any) => ({
      label: sourceLabel,
      fetchedAt,
      status: report?.status,
      plan: report?.planLabel,
      windows:
        report?.windows?.map(
          ({ label, usedPct, remainingPct, resetsAt }: any) => ({
            label,
            usedPct,
            remainingPct,
            resetsAt,
          }),
        ) || [],
      balances:
        report?.balances?.map(({ label, remaining, unit }: any) => ({
          label,
          remaining,
          unit,
        })) || [],
    }));
  }
  async mode(id: string, value: string) {
    if (!validId(id) || !validId(value)) throw Error("Invalid session or mode");
    await this.execute(["agent", "mode", id, value, "--json"]);
  }
  private async sdk(
    setting: string,
    target: string,
    patch?: import("./modelControls").Change | string,
    action?: import("./orchestration").Action,
  ) {
    const { listen } = json(await this.execute(["status", "--json"]));
    if (!listen) throw Error();
    const { file, home, env } = environment(setting);
    const path = isAbsolute(file)
      ? file
      : env.PATH.split(delimiter)
          .map((dir) => join(dir, file))
          .find((f) => existsSync(f));
    if (!path) throw Error();
    const result = promisify(execFile)(
      "node",
      [
        join(__dirname, "snapshot.js"),
        path,
        listen,
        target,
        ...(patch
          ? [typeof patch === "string" ? patch : JSON.stringify(patch)]
          : []),
      ],
      {
        env,
        cwd: home,
        timeout: action ? 60000 : 12000,
        maxBuffer: 12 * 1024 * 1024,
      },
    );
    if (action) {
      result.child.stdin?.on("error", () => {});
      result.child.stdin?.end(JSON.stringify(action));
    }
    return (await result).stdout.trim();
  }
  async action(
    setting: string,
    id: string,
    action: import("./orchestration").Action,
  ) {
    if (!validId(id)) throw Error("Invalid session");
    try {
      return json(await this.sdk(setting, id, "action", action));
    } catch {
      throw Error(
        "Paseo could not confirm this operation. Check session status and history before retrying.",
      );
    }
  }
  async change(
    setting: string,
    id: string,
    patch: import("./modelControls").Change,
  ) {
    if (!validId(id)) throw Error("Invalid session");
    try {
      if ((await this.sdk(setting, id, patch)) !== "ok") throw Error();
    } catch {
      throw Error(
        "Paseo could not confirm this change. Check that the session is idle and the provider supports this setting.",
      );
    }
  }
  async metadata(setting: string, target: string): Promise<Meta> {
    try {
      return json(await this.sdk(setting, target));
    } catch {
      if (target.startsWith("provider:")) {
        const models = json(
          await this.execute(["provider", "models", target.slice(9), "--json"]),
        );
        return {
          models: models.map(({ id, model }: any) => ({ id, label: model })),
          modes: [],
        };
      }
      const a = json(await this.execute(["inspect", target, "--json"]));
      return {
        model: a.Model,
        thinking: a.Thinking,
        mode: a.Mode,
        modes: a.AvailableModes || [],
        provider: a.Provider,
      };
    }
  }
  async page(setting: string, id: string, cursor?: unknown) {
    if (!validId(id)) throw Error("Invalid session");
    const raw = json(
      await this.sdk(
        setting,
        id,
        cursor ? "page:" + JSON.stringify(cursor) : "page",
      ),
    );
    return {
      items: raw.items
        .map((x: any) => entry(JSON.stringify(x)))
        .filter((x?: Entry) => x && x.role !== "permission") as Entry[],
      cursor: raw.cursor,
    };
  }
  logs(id: string) {
    if (!validId(id)) throw Error("Invalid session");
    return this.execute(["logs", id, "--tail", "80", "--no-color"]);
  }
}

function environment(setting: string) {
  const file = executable(setting);
  const home = homedir();
  const path = [
    ...(setting ? [dirname(file)] : []),
    join(home, ".local", "bin"),
    ...(process.env.PATH || "").split(delimiter).filter(isAbsolute),
  ].join(delimiter);
  return { file, home, env: { ...process.env, PATH: path, NO_COLOR: "1" } };
}
export type RequestInfo = { id: string; name: string; description: string };
export type Entry = {
  model?: string;
  role: string;
  text: string;
  key?: string;
  status?: string;
  summary?: string;
  detail?: string;
};
function display(value: unknown) {
  if (value == null) return "";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
// Only send public timeline fields to the webview. Never render metadata or raw HTML.
function toolEntry(item: any): Entry {
  const d = item.detail || {};
  const summary = display(
    d.command ??
      d.filePath ??
      d.query ??
      d.url ??
      d.label ??
      d.description ??
      "",
  )
    .split("\n")[0]
    .slice(0, 180);
  const chunks = [
    d.command,
    d.cwd && "cwd: " + d.cwd,
    d.filePath,
    d.query,
    d.url,
    d.unifiedDiff,
    !d.unifiedDiff ? d.oldString : null,
    !d.unifiedDiff ? d.newString : null,
    d.content,
    d.output,
    d.result,
    d.text,
    d.log,
    d.filePaths,
    d.input,
    d.exitCode != null ? "exit: " + d.exitCode : null,
    item.error,
  ]
    .map(display)
    .filter(Boolean);
  const detail = chunks.length ? chunks.join("\n") : display(item.detail);
  const status = item.status === "cancelled" ? "canceled" : item.status;
  return {
    role: "tool",
    key: item.callId,
    text: String(item.name || item.toolName || d.type || "Tool"),
    status: ["completed", "running", "failed", "canceled"].includes(status)
      ? status
      : "unknown",
    summary,
    detail:
      detail.length > 32768
        ? detail.slice(0, 16384) + "\n… [truncated] …\n" + detail.slice(-16384)
        : detail,
  };
}
export function entry(line: string): Entry | undefined {
  const item = json(line);
  if (!item) return;
  switch (item.type) {
    case "assistant_message":
    case "user_message":
      return typeof item.text === "string"
        ? {
            role: item.type === "user_message" ? "user" : "assistant",
            text: item.text,
            key: item.messageId,
            ...(typeof item.model === "string"
              ? { model: item.model }
              : typeof item.modelId === "string"
                ? { model: item.modelId }
                : {}),
          }
        : undefined;
    case "tool_call":
      return toolEntry(item);
    case "error":
      return {
        role: "error",
        text: String(item.message || item.text || "Agent error"),
      };
    default:
      if (String(item.type).includes("permission"))
        return { role: "permission", text: "" };
  }
}
export function follow(
  setting: string,
  id: string,
  receive: (e: Entry) => void,
  failed: () => void,
  tail = 80,
) {
  if (!validId(id)) throw Error("Invalid session");
  const { file, home, env } = environment(setting);
  const child = spawn(
    file,
    ["logs", id, "--follow", "--tail", String(tail), "--json"],
    { cwd: home, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let closed = false,
    buffer = "";
  const close = () => {
    closed = true;
    child.kill();
  };
  const fail = () => {
    if (!closed) {
      close();
      failed();
    }
  };
  child.once("error", fail).once("close", fail);
  child.stderr.setEncoding("utf8").on("data", (s: string) => {
    if (/rewound|replaced|observation stopped|missed/i.test(s)) fail();
  });
  child.stdout.setEncoding("utf8").on("data", (s: string) => {
    if (closed) return;
    buffer += s;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    if (buffer.length > 8 * 1024 * 1024) return fail();
    try {
      for (const line of lines) {
        if (!line.trim()) continue;
        const e = entry(line);
        if (e) receive(e);
      }
    } catch {
      fail();
    }
  });
  return close;
}
