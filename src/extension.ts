import * as vs from "vscode";
import { Sidebar } from "./sidebarProvider";
export function activate(ctx: vs.ExtensionContext) {
  const sidebar = new Sidebar(ctx.extensionPath);
  ctx.subscriptions.push(
    sidebar,
    vs.window.registerWebviewViewProvider("paseoSidebar.chat", sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
}
