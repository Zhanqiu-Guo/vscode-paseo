import * as vs from "vscode";
import { Sidebar } from "./sidebarProvider";
export function activate(ctx: vs.ExtensionContext) {
  const sidebar = new Sidebar(
    ctx.extensionPath,
    ctx.workspaceState,
    ctx.globalState,
  );
  ctx.subscriptions.push(
    sidebar,
    vs.workspace.registerTextDocumentContentProvider("paseo-empty", {
      provideTextDocumentContent: () => "",
    }),
    vs.window.registerWebviewViewProvider("paseoSidebar.chat", sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vs.commands.registerCommand("paseoSidebar.openTab", () => {
      const panel = vs.window.createWebviewPanel(
        "paseoSidebar.editor",
        "Paseo",
        vs.ViewColumn.Active,
        { retainContextWhenHidden: true },
      );
      sidebar.mount(panel);
    }),
    vs.commands.registerCommand(
      "paseoSidebar.reference",
      async (uri?: vs.Uri) => {
        const editor = vs.window.activeTextEditor;
        const doc = uri || editor?.document.uri;
        if (!doc) return;
        const selection =
          !uri && editor && !editor.selection.isEmpty
            ? editor.selection
            : undefined;
        const end = selection
          ? selection.end.line + (selection.end.character ? 1 : 0)
          : 0;
        const path =
          doc.fsPath +
          (selection ? "#L" + (selection.start.line + 1) + "-L" + end : "");
        await vs.commands.executeCommand("paseoSidebar.chat.focus");
        sidebar.reference(path);
      },
    ),
  );
}
