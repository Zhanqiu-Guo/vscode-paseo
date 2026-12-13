# Paseo 侧边栏

[English](README.md) · [下载 VSIX](https://github.com/Zhanqiu-Guo/vscode-paseo/releases) · [Paseo CLI 文档](https://paseo.sh/docs/cli.md)

在 VS Code 里启动 Codex、Claude Code 或 Antigravity，切换会话并查看最近的输出。通过 Remote SSH 使用时，扩展和 Paseo 都在同一台远程主机运行，无需额外转发端口或启用中继。

这是独立开发的非官方扩展。请另外安装 Paseo 和需要的编程助手。

[完整使用指南](docs/guide.zh-CN.md) · 安装与升级、历史、审批、文件引用、用量和排错。以下截图使用模拟数据。

点击附件旁的模型名，点击左侧供应商，再从右侧选择模型。点击模型旁的强度可调整思考设置。空闲会话也可以切换。悬停圆环查看上下文，点击打开用量。设置中的「工作区工具」提供 Git 差异、手机配对、主机管理和定时任务。

跨供应商切换在下一次发送时确认。点击「模型名 + 思考强度」可选择模型，点击当前权限模式可切换审批方式。两个菜单底部都能调整 Effort 和服务支持的 Ultracode、速度等选项。在会话中展开「子任务」可查看活动、委派任务或配置调度。

![Model picker](docs/images/picker-dark.png) ![Tool details](docs/images/tools-light.png) ![Speed](docs/images/speed-dark.png) ![Subagents](docs/images/workers-light.png)

## 快速开始

1. 使用 VS Code 1.85 或更高版本打开受信任的项目。使用 Remote SSH 时，请先连到运行 Paseo 的计算节点。
2. 在集成终端执行 `paseo status`。如需安装，请参考 [Paseo 官方指南](https://paseo.sh/docs)，并在同一台机器上登录编程助手。
3. 从 Releases 下载 VSIX。在命令面板运行 **Extensions: Install from VSIX…**，选择安装包。使用远程窗口时，确认扩展已安装在 SSH 主机上。
4. 在活动栏打开 **Paseo**，确认工作目录，选择助手并按 Ctrl+Enter 或 Cmd+Enter 发送。例如「请介绍测试目录的结构，不要改文件」。

新对话使用当前窗口的第一个文件夹。勾选「所有项目」可查看同一服务中其他目录的会话。等任务结束后可在原会话目录中追问。会话列表自动更新。点击书签收藏会话，在历史中筛选收藏。

## 兼容性与限制

- 已在 Linux 上连接 Paseo CLI 0.21.2。Windows 可以通过 Remote SSH 连接 Linux。尚未验证 Windows 原生 CLI 和 macOS。
- 找不到程序时，在本地或远程用户设置中把 `paseoSidebar.executable` 设为可信程序的绝对路径。确认扩展宿主可找到 Node，并在同一账号运行 `paseo ls --global`。
- 选中会话后加载最近 80 条记录，向上滚动自动补载历史，侧边栏可见时继续接收实时事件。Markdown 和代码高亮在本地渲染，禁用内嵌 HTML 和外部图片。运行时点击双竖线可中断任务。权限请求需逐条确认，摘要信息不足时请先在 Paseo 中核对操作内容。超时后请先检查任务状态，避免重复发送。
- 集群作业到期可能导致服务停止。切换节点后请重新检查服务。

## 隐私与权限

扩展在本地筛选服务返回的会话信息，不收集遥测数据。草稿仅保存在当前侧边栏内存中。提示词通过进程参数传递，在部分共享主机上可能对其他用户可见，请勿输入密钥。Paseo 和模型服务可能按自身设置保留对话、访问文件、执行操作并产生费用。

## 开发

使用 Node.js 22.22 或更新版本，依次运行 `npm ci --ignore-scripts`、`npm test`、`npm run package`。详见 [贡献指南](CONTRIBUTING.md)。

采用 MIT 许可证。感谢 [Paseo](https://github.com/getpaseo/paseo) 提供 CLI。


供应商标识来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，随插件本地打包。[许可说明](assets/PROVIDER_ICONS_LICENSE.txt)
