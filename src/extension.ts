import * as vs from "vscode";
import { Sidebar } from "./sidebarProvider";
export function activate(ctx: vs.ExtensionContext) {
  ctx.subscriptions.push(
    vs.window.registerWebviewViewProvider(
      "paseoSidebar.chat",
      new Sidebar(ctx.extensionPath),
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );
}
