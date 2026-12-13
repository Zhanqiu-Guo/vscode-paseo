import { resolve, relative, isAbsolute, sep } from "node:path";
import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
export function canonical(path: string) {
  const full = resolve(path.replace(/^~(?=\/|$)/, homedir()));
  try {
    return realpathSync(full);
  } catch {
    return full;
  }
}
export function locate(root: string, raw: string) {
  if (!raw || raw.length > 4096 || /[\r\n\0]/.test(raw)) return;
  try {
    const match = raw.match(/(?:#L|:)(\d+)(?:-L?\d+|:\d+)?$/);
    const target = realpathSync(
      resolve(root, match ? raw.slice(0, match.index) : raw),
    );
    const path = relative(canonical(root), target);
    if (
      path === ".." ||
      path.startsWith(".." + sep) ||
      isAbsolute(path) ||
      !statSync(target).isFile()
    )
      return;
    return {
      path: path.split(sep).join("/"),
      target,
      line: match ? Number(match[1]) : undefined,
    };
  } catch {
    return;
  }
}
