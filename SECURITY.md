# Security policy

Report a vulnerability through [GitHub private reporting](https://github.com/yqc1/JAgent/security/advisories/new). Please use synthetic data and omit bearer tokens, private prompts, provider keys and customer records.

JAgent is a trusted local development toolkit. The CLI and demo bind to loopback. The demonstration gateway serves a single user and synthetic fixtures, in memory by default or in a private directory with `--state-dir`. Never port-forward it as a production service. In a business deployment, authenticate every user and authorize individual records, tools, attachments and approvals at the host boundary.

- Use a dedicated workspace. File access controls, MCP stdio and command allowlists do not provide OS isolation. Only install trusted extensions. Grant the minimum folder and tool access required.
- An LLM provider may receive prompts, tool results and document excerpts. Keep session files, logs and workspaces private. Check the destination before testing a model.
- A board receipt protects a bounded history of commands. Approval applies to a specific operation. Cancellation does not reverse file or business effects. Verify business revisions and use idempotency keys when committing changes.
- Use the latest tagged release. The project is pre-1.0. Published binaries are development builds without a code-signing certificate. Checksums are provided for transfer verification.

## Desktop employees and business sites

The main agent and assigned employees in personal desktop chat can read the active folder and its Git history. Paths, text, requests, tool results and selected briefs can reach the configured model. Keep secrets outside that folder. Name filters cannot identify every sensitive file. The default folder belongs to this profile. Selecting an external folder does not reauthorize it on restart.

By default, file changes and shell requests are confirmed individually. Workspace mode allows direct file edits. Full access additionally permits commands after a native confirmation. These choices cover the current chat and its delegated workers only. New chats, forks, workspace changes and restarts reset the choice. A change applies to the next send. Stop an active run to interrupt it. Hiring, MCP requests and business websites have separate checks. **Bash and PowerShell run with your OS privileges, without process isolation.** A command can access other directories, use the network or launch other processes. Inspect the entire script, binary and working directory. Disable terminal access on untrusted tasks. Cancellation and timeouts make a best effort to stop descendants and cannot undo earlier effects. Use a separate OS user or isolated machine when you need a security boundary.

A desktop creation tool cannot write until its proposal is approved. The trusted host checks the roster revision, and checks the active identity and brief before dispatch. Do not expose host credentials or employee-directory operations to untrusted clients. Rejecting a proposal has no effect on earlier approved changes.

Personal chat uses your configured model. A web assistant operates in a separate, temporary browser session. Enter credentials only on a site you trust, inside its business window. Never place them in chat, employee profiles or URLs. Web recipes use local browser storage. The local roster uses a profile-specific file outside the working directory. Neither is an encrypted credential vault.

Only use pages you are authorized to access. Restrict selected columns and check the actual destination record. The website can process changes immediately, including autosave or submission. Stopping does not undo side effects. The website may load external resources. Read the [field and navigation limits](docs/employees.md#english). A custom host must authorize each employee profile on the server before asking the runtime to execute it.

## Account and review boundaries

Each desktop launch requires [GitHub sign-in](docs/github.md) and a verified provider profile. The numeric GitHub ID selects a local directory. Keys are encrypted using operating-system storage and bound to the account, entry, provider and endpoint. Sign-out leaves GitHub CLI and saved keys in place. Use separate operating-system accounts on shared devices. Never rely on a local client as an authorization boundary. Only authorize a device code shown on your own machine for an app you recognize. Never send credentials or codes in issues. The desktop identity does not authenticate a business API. Browser applications must authorize each request on the server and preserve their host's CSRF controls.

The Windows package includes a checksum-pinned GitHub CLI. Its [browser device flow](https://cli.github.com/manual/gh_auth_login) grants the CLI repository, organization-read and Gist permissions and updates its active login. It may fall back to a local configuration file if the system credential store is unavailable. The desktop only queries the numeric ID and login. To limit grants to public identity, distribute a [dedicated OAuth app](examples/github-oauth/README.md) with empty scopes. Keep its client secret solely on the exchange service. Disable body logging, require TLS and rate-limit the endpoint.

A repeatable Java role must be reviewed for side effects outside its declared tools. Keep each storage directory private and assign exactly one writer. The preview and board version check cannot make a separate external transaction atomic. A saved pre-dispatch question can survive a restart. Never automatically replay an interrupted write.

# 使用边界

JAgent 用于受信任的本地开发环境。提供模型和文件访问前，先选择可以交给该供应商处理的独立工作区。

- SDK 默认只允许标记为 READ 的工具。风险标签由工具作者提供。Java 插件、命令配置、MCP 程序和技能目录都应来自可信来源。打开带 MCP 的配置会启动进程，即使只是列出角色。
- 文件工具检查相对路径、常见隐藏目录、链接及文件大小。文件名过滤无法识别所有敏感内容。不要把家目录、凭据目录或伴有恶意进程的目录作为工作区。
- 可编辑工具和命令执行需要显式授权。命令别名固定参数，执行项目脚本或构建文件仍可运行任意项目逻辑。对不受信任的项目使用独立 OS 账户、容器或虚拟机。
- 应用默认仅监听 127.0.0.1。通过 JAGENT_TOKEN 传入随机本地令牌，避免把临时令牌写入持久日志。不要把端口直接暴露给局域网或公网。它是单用户接口，不提供租户隔离。
- Vue 客户端只接入业务方授权的接口。生产网关须按用户、租户、资源与动作限制访问，验证请求来源，过滤会话标题、任务板、事件流与审批参数。模型密钥与 Java 本地令牌保留在后端。切换账号时重建客户端和组件。前端页面选择、隐藏字段及只读控件只影响界面，业务动作执行前仍需核对权限。差旅示例网关仅面向本机的合成数据。
- 默认浏览器登录由 GitHub CLI 发起，会授予 CLI 仓库读写、组织读取及 Gist 权限。若要限制为公开身份，可使用[自有 OAuth 应用](examples/github-oauth/README.md)，应用密钥仅存于服务端。
- 桌面登录按 GitHub 数字 ID 分开本机目录。退出 JAgent 后已保存的密钥和 CLI 登录仍在。共用电脑时请使用不同系统账户。不能用本机登录状态替代服务端鉴权。
- 文件会话以明文 JSON 保存用户输入、回答、工具参数和工具结果。事件里可能包含审批参数、路径和模型文本。存储在访问受控的独立目录，按需清除。CLI 和服务配置只引用环境变量名。桌面手动输入的模型凭据由系统安全存储加密后保留，仍应保护当前系统账户，防止其他本机程序访问。禁止把密钥放入项目配置、任务、MCP 启动参数、技能或提示词。
- Electron 主进程通过子进程输入管道向本机 Java 服务传递临时令牌。渲染进程只拿到约定的操作接口。React 面板扩展与主应用具有相同的前端权限，打包前应审查其源码。不要装载未知来源的扩展或分发含凭据的工作区。
- 任务板、收件记录、交付内容、命令回执、历史会话和本地模板可能包含敏感数据，应用不提供磁盘加密。请把状态目录放在工具工作区之外，限制同一目录只有一个服务写入。任务通信范围控制传给 Agent 的上下文，工作区所有者可以读取完整历史。
- 桌面主 Agent 和已确认的本地员工默认可以读取当前工作目录、查询环境和 Git，写入与终端命令默认逐次确认。工作区自动允许直接使用文件写入工具，完全访问还允许直接运行命令。提升权限需在系统对话框确认，仅限本会话主 Agent 和受派员工，下一次发送时生效。新会话、分支、切换目录或重启时恢复默认。已执行的任务不会因改档自动停止。创建员工、MCP 工具调用、网页填入独立确认。退出后回到本账号的「工作文件」。外部目录、技能与 MCP 服务仅对当前连接生效。Bash 和 PowerShell 按当前系统账户权限运行，可访问目录之外的文件和网络。请核对完整命令。只读选项会同时关闭终端。读取的文件、技能与工具结果可能发送至当前模型。工作目录以外的独立技能和 MCP 配置也应来自可信来源。MCP 进程具备当前用户的本机权限，逐次确认只约束 JAgent 发起的工具调用，不会隔离进程自身的行为。避免在启动参数中传递隐私信息。
- 指派时确认敏感能力只影响本次可选工具范围。执行阶段仍按服务端策略审批。恢复和重试前核对外部业务记录，在写入端实现鉴权、数据版本校验和幂等。
- 取消和失败只回滚对话提交。已发送的请求、已写文件和其他外部副作用不自动撤销。第三方扩展需响应中断并调用 `context.check()`。

发现安全问题请通过 [GitHub 私密报告](https://github.com/yqc1/JAgent/security/advisories/new) 联系维护者。请先移除密钥、个人数据及真实客户内容。
