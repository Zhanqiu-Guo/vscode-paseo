# 使用 Paseo 侧边栏

[English](guide.md) · [返回首页](../README.zh-CN.md)

## 安装与迁移

1. 打开受信任的 VS Code 工作区。使用 Remote SSH 时，先连到运行 Paseo 的主机。集群用户请确认登录节点与计算节点的区别。
2. 在该窗口的集成终端检查 `node -v`、`paseo status`、`paseo provider ls`。推荐 Node 22.22 或更新版本和通过 npm 安装的 `@getpaseo/cli`。仅在已经配置过但未运行时执行 `paseo start`。
3. [下载 VSIX](https://github.com/Zhanqiu-Guo/vscode-paseo/releases)，按 Ctrl+Shift+P 执行 **Extensions: Install from VSIX…**。如果文件在远程主机，也可以在该主机的 VS Code 终端执行 `code --install-extension /path/to/vscode-paseo-0.4.0.vsix`。确认扩展装在 SSH 主机上。
4. 0.2.0 可直接升级。若早期原型也在运行，请在扩展面板禁用 `local-tools.paseo-sidebar`，保留 `zhanqiu-guo.vscode-paseo`。保存草稿后执行 **Developer: Reload Window**。点击活动栏的 Paseo 图标，或运行 **Paseo: Open in Editor**。

## 第一次对话

核对顶部主机名和目录，悬停可查看路径。右上角加号新建对话。先选择助手和模型，再看底部的审批方式。可输入「请介绍这个项目的测试入口，不要修改文件」，用 Ctrl+Enter 或 Cmd+Enter 发送。空闲时上箭头发送消息，输入为空时禁用。运行时同一按钮变成双竖线，点击会中断当前任务，不能断点续跑。运行中可写草稿，完成后再发送。

菜单来自当前主机上已启用且可用的助手。安装桌面版或 VS Code 扩展并不代表远程 CLI 已就绪。缺少 Antigravity 时，在同一台主机执行 `paseo provider diagnostic antigravity` 和 `paseo provider models antigravity`，核对登录状态与 PATH，再点击刷新。无需把诊断中的账号信息发出来。

## 审批与权限

点击底部模式旁的问号读取助手说明。新对话在首次发送时使用所选模式，已有对话切换后立即向 Paseo 提交变更。Codex 的 Auto-review、Claude 的 Auto 和 Antigravity 的 Auto 各有自己的规则。Auto 不等于无条件放行。默认模式为 Full access 的 Antigravity 在新对话中优先选择 Default。高权限模式需要二次确认。逐条请求仍可在侧栏审阅、允许或拒绝。若摘要不足，请先去 Paseo 核实。插件不会修改服务的全局默认值。

## 历史、设置与用量

- **时钟** 打开可搜索的非归档会话。按名称、助手、路径筛选。「所有项目」限同一 Paseo 服务，追问使用原会话目录。上方「加载更早记录」可从 80 条逐步增加到 640 条时间线事件。
- **滑杆** 选择多根工作区中的目录、首选助手、工具活动显示及回车发送偏好。默认从首个文件夹开始。新会话优先复用规范路径唯一匹配的 Paseo 工作区。若要使用特定 Git worktree，请打开其根目录。没有唯一匹配时传入当前目录，不向上猜父仓库。
- **柱状图或底部上下文** 上半区来自 SDK 的最近一次会话报告。窗口占用百分比为已占用 token 除以上限。输入、输出、缓存和费用均按原始报告显示，未必是累计值。下半区为不同账号的已用额度、重置时间和可用余额。点击「刷新账号用量」主动查询。破折号表示未报告，不代表零消耗。示例截图使用模拟数据。

## 文件与代码

从资源管理器拖动文件到聊天框、点击回形针，或者选中代码后右键 **Paseo: Add Reference to Chat**。插入的是相对路径和可选行号，如 `@src/main.ts#L5-L9`，不会自动上传文件正文。请先保存改动。点击回复中的项目内 Markdown 文件链接或 `src/main.ts:12` 打开目标行。跨目录、指向目录外的符号链接和不存在的路径会被拒绝。远程窗口无法识别本机拖放路径时，请用回形针选择远端文件。

## 排错

若模式不可用，请检查 Node 版本和 npm 安装的 Paseo CLI 是否带有 SDK。高级功能读取本机 Unix 套接字或回环地址；密码保护的 TCP 服务及自定义 CLI 包装脚本可能无法获取完整元数据。需要时在远端用户设置配置 `paseoSidebar.executable`。会话使用 CLI 进程参数传递提示词，共享系统中请勿输入凭据。插件按 VS Code 的浅色、深色和两种高对比度主题切换配色。


## 阅读工具记录

点击工具组标题展开或收起相邻调用。点击 Read、Bash 等单行可查看助手提供的路径、命令、输出、退出码和错误。绿勾表示完成，红叉表示失败，灰色斜杠表示取消，时钟表示运行中，灰色横线表示文本。长输出只显示开头和结尾。点击「折叠所有工具」把当前记录汇总为一个计数，再点「展开所有工具」即可展开全部详情。分享截图前检查输出是否含敏感信息。

## 连接与功能范围

- 新会话可选择模型。已有会话可以切换审批模式，暂不能在插件内原地换模型。
- Remote SSH 在远程主机上运行扩展。另一台已经配对的 Paseo 客户端可以访问同一服务。插件没有手机配对、中继配置或跨主机管理界面。手机连接见 [Paseo 官方连接指南](https://paseo.sh/docs/connectivity)。配对链接和二维码请勿公开。
