import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, delimiter, dirname } from "node:path";
import { promisify } from "node:util";

export type Agent = {
  id: string;
  name: string;
  provider: string;
  status: string;
  cwd: string;
};
export type Execute = (args: string[]) => Promise<string>;

export function executable(setting: string) {
  if (setting && !isAbsolute(setting))
    throw Error("paseoSidebar.executable must be an absolute path.");
  return setting || "paseo";
}
export function runner(setting: string): Execute {
  return async (args) => {
    const file = executable(setting);
    const home = homedir();
    const path = [
      ...(setting ? [dirname(file)] : []),
      join(home, ".local", "bin"),
      ...(process.env.PATH || "").split(delimiter).filter(isAbsolute),
    ].join(delimiter);
    try {
      const result = await promisify(execFile)(file, args, {
        cwd: home,
        timeout: 45000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, PATH: path, NO_COLOR: "1" },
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
          (all ||
            resolve(a.cwd.replace(/^~(?=\/|$)/, homedir())) ===
              resolve(folder)),
      )
      .map(({ id, name, provider, status, cwd }) => ({
        id,
        name: name && name !== "-" ? name : id.slice(0, 8),
        provider,
        status,
        cwd,
      }));
  }
  async send(folder: string, id: string, provider: string, text: string) {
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
    if (!isAbsolute(folder) || !["codex", "claude"].includes(provider))
      throw Error("Select a folder and provider");
    const result = json(
      await this.execute([
        "run",
        "--json",
        "--no-wait",
        "--cwd",
        folder,
        "--provider",
        provider,
        "--",
        text,
      ]),
    );
    const created = result?.agentId || result?.id;
    if (!validId(created))
      throw Error("No session ID returned. Refresh before retrying.");
    return created;
  }
  logs(id: string) {
    if (!validId(id)) throw Error("Invalid session");
    return this.execute(["logs", id, "--tail", "80", "--no-color"]);
  }
}
