# 用 JAgent 处理本地任务

[English](#english) · [桌面端入门](desktop.md) · [员工与自动协作](employees.md)

[登录 GitHub 并配置支持工具调用的模型](github.md)后，个人会话会自动连接本账号的「工作文件」目录。点输入框里的文件夹可以打开当前目录、进入已有项目、调整本次权限，或加载技能和 MCP 服务。打开「Agent 与技能 → 工具」可以核对当前可用的能力。

## 从提交记录到日报

1. 对主 Agent 说「每天帮我核对 Git 提交，按主题整理日报，附提交编号。请为这项工作创建一个员工，接活关键词是 Git 日报。」
2. 核对姓名、职责、接活关键词和要求。只有点「确认创建员工」且后端保存成功后才会出现创建回执。也可以点「手动填写」或在「我的员工」中直接创建。
3. 在输入框点「工作文件 → 选择目录」，选择可信仓库的根目录。可勾选「带上当前草稿」把文字复制到新会话。原草稿保留，历史消息不会随之复制，切换不会自动发送。
4. 说「帮我整理 Git 日报」。看到匹配到的人再发送。检查短哈希、提交标题和日期。若要落盘，可要求「把 Git 日报写到 日报.md」，核对后只授权这一次写入。

Git 读取的是本地 HEAD 可达的提交，按本地时区和提交时间筛选。它不会拉取远端，也不会把未提交的改动算入日报。默认查今天的 25 条，可指定昨天、本周或最近记录，每次最多 50 条。结果受长度预算限制。提交人是仓库记录中的作者，登录 GitHub 不会自动筛出当前用户。请在任务中说明需要筛选的作者。创建员工只保存工作方式，需要时再发消息，不会添加系统定时任务。

[![主 Agent 在会话中提交 Git 日报助理的档案供用户核对](images/desktop-hiring.png)](images/desktop-hiring.png)

## 当前目录的权限

| 工具 | 使用范围 |
| --- | --- |
| `workspace_info` | 当前目录、系统、当地时间、仓库状态和可用终端。不会列出环境变量。 |
| `list_files`、`search_files`、`read_file` | 使用相对路径。读取 1 MiB 以内的 UTF-8 文本，跳过点文件、链接和部分常见的敏感路径。 |
| `git_log` | 本机需安装 Git。只读取所选项目自己的 `.git` 目录，不向上找仓库。链接工作树、子模块的 gitfile 或共享对象库不在此入口支持范围内。 |
| `write_file`、`edit_file` | 新建不覆盖。编辑仅替换一处完全匹配的原文。拒绝不会执行本次修改。 |
| `bash`、`powershell` | 只显示检测到的终端。Windows 使用 Git for Windows 的 Bash 和系统 PowerShell。核对程序、启动目录与完整命令，批准一次只运行这次请求。非交互执行，单条命令超时上限 60 秒。 |
| `create_employee`、`list_employees` | 仅主 Agent 可用。前者提议创建，确认后落盘。后者仅查本地员工的姓名和启用状态。 |

个人会话和普通项目默认允许申请修改和终端执行。取消「允许申请修改文件」会一并关闭终端，也可以单独关闭终端。练习示例默认文件只读。读取的内容、提交信息、路径、职责和命令输出可能发送给所选模型。命令和 MCP 程序拥有当前系统账号权限，可能联网或访问其他目录。只打开可信项目，避免把私钥、凭据或客户隐私放进工作目录。审批和路径检查不能代替操作系统隔离。取消执行无法撤回已发生的操作。

## 先试一次日常任务

1. 在「模型与服务」中选择支持工具调用的模型，点击「保存并应用」。已保存的个人模型重启后仍可使用。切换到「新会话」，点击「本地任务」。
2. 点击「载入练习示例」。程序在个人数据目录的 `practice` 下准备[三份虚构资料和两项技能](../examples/daily)，并选择[随附的 Java MCP 服务](../jagent-server/src/main/java/dev/jagent/server/examples/ExpenseMcp.java)。重复载入会保留原有文件。
3. 只查看资料即可保持只读。要实际创建文件，勾选「允许申请修改文件」，点击「进入工作区」。点击示例问题会填入草稿，核对后再点击「运行」。
4. 点击会话顶部「本地任务 → 打开文件夹」查看成果。任务结束后可点「返回个人工作区」，本次连接的目录权限和 MCP 程序随之释放。

**会议待办**　可以直接输入下面这段话。

> 读取会议纪要.md，用 meeting-actions 技能按日期整理待办。只列出待处理事项，把待确认信息放在末尾。申请创建行动清单.md，不联系任何人。

在写入预览里检查两个日期、负责人和文件名。选择「允许本次调用」后，打开实际文件比对。已完成的搜索入口联调应当略去，内测日期仍待确认。若同名文件已存在，换一个文件名，或明确指定待替换的原文和新内容，复核后再批准编辑。

**票据核对**　新建一个会话后输入下列内容。

> 加载 expense-check 技能，读取差旅报销.csv。仅把票据齐全的金额逐笔交给 travel_total，金额用两位小数字符串。列出已核金额与待补单号。只核对，不报销。

MCP 调用预览中应只有 `"186.50"` 和 `"42.00"`。允许后核对结果应为 228.50 元。TR-03 的 36.80 元单独列为待补。选择拒绝时，程序不会执行本次工具调用。

## 将一次交接拆给三名 Agent

普通任务可直接发给主 Agent。请在「载入练习示例」后主动勾选「加入练习角色」再进入。这会为练习看板加入资料核对与文稿整理，日常聊天不受影响。下面演示需要逐项指定权限和人工交接的流程。点侧栏工作空间右侧的「＋」新建空白协作，逐个点击「指派 Agent」。使用「工具与技能」收窄权限，在「提示词」写本次要求，再到「依赖与通信」设置前置任务和复核人。表中的编号适用于新建的空白任务板。

| 任务与角色 | 本次授权 | 执行要求 |
| --- | --- | --- |
| T-01 主 Agent | `ask_peer`、`team_send` | 向 T-02 询问演示清单负责人和截止日，收到回复后转给 Atlas。由负责人复核 |
| T-02 资料核对 | `team_inbox`、`team_reply`、`read_file`、`open_skill` 和 `meeting-actions` | 读取收件箱、技能与纪要，引用提问 ID 答复 T-01。交付两项待办。此例选择无需复核 |
| T-03 文稿整理 | `ask_owner` | 依赖 T-01、T-02。向负责人询问交付方式，汇总两项已通过的交付，按反馈修改。由负责人复核 |



先接收 T-03，确认它会等待前置结果。向全体广播「保留纪要中的原始日期」。接收 T-01，等它提问后再接收 T-02。T-02 引用原消息答复，T-01 通过复核后 T-03 才会执行。点击「回复问题」，填写「使用内部邮件，仅拟稿，不发送」。通信中心可查看提问、引用和交付物。

复核草稿时，逐项比对负责人、日期、交付方式和未确定事项。需要修改时填写「退回意见」，点击「退回修改 → 恢复执行」。已通过的任务也可以重新指派。比如把撰稿任务的工具清空，工具调用上限设为 0，保留两项前置依赖，只根据上游结果拟稿。改派会使旧结果和下游草稿失效。旧版本仍可回看，发送新附件时只可选当前交付物。



指派版本和交付版本分别计数。一次指派可以经历多轮退回、修订和复核。实测中的第三版稿件来自第二次指派。附件在当前任务板内转交给 Atlas，不会发出电子邮件。

## 换成自己的资料和扩展

**工作目录**　选择独立目录，建议先放入少量非敏感文件。工作区默认提供列目录、检索和读取。启用写入申请后，主 Agent 可以申请创建或精确编辑文件。普通目录没有预设的额外角色。只有主 Agent 可以使用此入口连接的 MCP 工具，派发协作时还可进一步限制。

**技能目录**　把根目录与资料目录分开。在根目录的直接子目录中放置 UTF-8 的 `SKILL.md`。例如保存为 `skills/order-summary/SKILL.md`，在界面选择 `skills`。

```markdown
---
name: order-summary
description: 按订单号整理订单状态和缺失字段
---
只读取指定订单表，按编号排序。将缺少发货日期的记录单列为待确认。
未找到的信息写成“未知”。不提交订单，不联系客户。
```

名称使用 1 到 64 个字母、数字、下划线或短横线。支持单行 `name` 和 `description`。`open_skill` 按需加载正文，技能中的脚本不会自动运行。更改正文后重新进入工作区，旧任务需要重新指派。参考[会议技能](../examples/daily/skills/meeting-actions/SKILL.md)和[费用技能](../examples/daily/skills/expense-check/SKILL.md)。

**MCP 配置**　单独选择一个工作目录以外的 JSON 文件。下面是 Windows 示例，需把程序和参数替换为自己的可信服务。

```json
{
  "mcpServers": {
    "orders": {
      "type": "stdio",
      "command": "C:/Tools/jdk/bin/java.exe",
      "args": ["-jar", "C:/Tools/orders-server.jar"]
    }
  }
}
```

也可以使用 `{"mcp":{"orders":["C:/Tools/jdk/bin/java.exe","-jar","C:/Tools/orders-server.jar"]}}`。仅接受一种格式，最多 8 个本机服务，清单上限 64 KiB。此入口不接收远程 URL、环境变量或整份 JAgent 项目配置。程序在所选工作目录启动，请核对确认框中的每一条命令。示例服务发布的工具 `total` 在 `travel` 名下显示为 `travel_total`。

**Java 业务插件**　宿主可以通过 `Agent.builder().plugin(...)` 组合 `AgentPlugin`、`Skills.from(...)` 和 MCP 工具。见[可执行的插件组合测试](../jagent-server/src/test/java/dev/jagent/server/LocalExtensionsTest.java)。需要自定义操作面板时，参见[独立业务系统接入](desktop.md#业务系统接入)和[模型配置](configuration.md)。

## 退出后会保留什么

- 个人模型配置和工作文件会保留。个人工作文件会在重启后自动连接。外部目录、技能和 MCP 需重新选择。工作目录、技能目录、服务命令、写入和终端选项共同区分历史。回看示例可再次点「载入练习示例」，选择与上次一致的写入选项，再从左栏进入原任务板。
- 会话、任务板、消息和交付物可恢复。活动运行和逐条工具事件只保存在服务内存中，服务重启后不会自动重复执行操作。退出应用前先处理未发送的草稿。
- 本地文件可能会随工具结果发送给当前模型。云模型可能产生费用。MCP 程序拥有当前系统用户的权限，工具审批只约束由 JAgent 发起的调用。详情见[使用边界](../SECURITY.md)与[桌面实测记录](verification.md)。

## English

Open a personal chat with a tool-capable model. The folder control initially points to **工作文件**, a dedicated directory for this profile. Choose **选择目录** to open a trusted project. **带上当前草稿** copies an ordinary unsent draft into a fresh chat. Your roster follows the account. Conversation history stays with the folder and permissions. On restart, personal chat returns to its default folder.

Ask for a Git reporter, specify an easy trigger phrase, and approve the proposed profile. Then send that phrase. `git_log` reads local HEAD history, using the computer's time zone and commit timestamps. It does not fetch a remote or include uncommitted work. Pick a checkout with a standalone `.git` directory. Linked worktrees and alternate object stores are excluded. The default is 25 commits today, with a maximum of 50 per request. Choose yesterday, this week or recent commits as needed. Hiring an assistant does not schedule future runs.

The main agent and assigned employees can search and read text files, inspect the workspace and request edits. Each new file, exact replacement or command needs your approval. Turn off **允许申请修改文件** to disable built-in writes and shell access. **允许申请运行终端命令** controls terminal access separately in a writable folder. Windows detects Git for Windows Bash and Windows PowerShell when installed. Shell commands start inside the selected folder and run with your OS privileges, including access to other files and the network. MCP services have their own process privileges. Stop cannot undo completed effects. File contents, Git metadata, tool results and local paths can reach your model provider. [Security](../SECURITY.md)
