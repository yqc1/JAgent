# 用 JAgent 处理本地任务

[English](#english) · [会话与员工](desktop.md#自动协作) · [使用边界](../SECURITY.md)

## 从提交记录到日报

登录后默认连接本账号的「工作文件」。点输入框右下角的目录名，选择有权使用的本地 Git 仓库。可先取消修改与终端选项，核对仓库后再决定是否写文件。

1. 说「帮我建个 Git 日报助理。按模块归类变更，附提交编号。」核对名称、工作职责和要求后再确认。
2. 说「整理今天这个仓库的改动给同事看」。检查实际提交短哈希、日期和标题。如果目录里没有仓库或主机未找到 Git，请选对仓库或安装 Git 后重新连接。
3. 需要保存时说明文件名和要更新的段落。默认情况下，先检查文件路径和待写内容，再决定是否批准。创建员工本身不会自动设置每天执行。

## 当前目录的权限

当前工作区先限定可用工具，会话权限只能在这个范围内调整。下表适用于个人会话的主 Agent 和本次受派员工。

| 会话选项 | 文件读取、检索与 Git | 文件工具的写入与精确编辑 | Bash 与 PowerShell | 主 Agent 的建档和 MCP 调用 |
| --- | --- | --- | --- | --- |
| 只读 | 允许 | 禁止 | 禁止 | 禁止 |
| 请求批准（默认） | 允许 | 逐次确认 | 逐次确认 | 逐次确认 |
| 工作区自动 | 允许 | 当前目录内自动 | 逐次确认 | 逐次确认 |
| 完全访问 | 允许 | 当前目录内自动 | 可直接执行 | 逐次确认 |

完全访问需要在系统对话框再次确认。**终端命令使用当前系统账号，能修改或删除目录外的内容，也可能访问网络。** 仅对可信任务开启。请勿把「工作目录」当成系统沙箱。使用只读目录或未授权终端时，不能通过会话开关补开这些工具。

在同一连接内每个会话单独记住选项。新会话和分支恢复请求批准。重新连接、退出账户或重启应用会清空临时授权。切换档位从下一次发送生效。运行中要中止原授权下的操作，请直接停止本轮。已发生的变更不会回滚。

个人会话的员工可以使用该轮提供的文件工具、Git、已启用的终端和 `open_skill`。他们不能再创建员工、转派、直接调用 MCP 或获得网页登录状态。网页工作需手动进入业务窗口，在本机核对和确认。网站可能在字段变化时自动保存。只有你能决定是否在原网站执行最终操作。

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

个人模型配置、账号对应的工作文件、已保存的会话和任务板会保留。再次打开应用需重新登录。外部目录、技能目录和 MCP 服务需重新选择。要找回某个工作区的历史，请使用相同的目录和工具配置。运行中的请求、未提交草稿、权限档位和临时网站登录状态不会自动恢复。

读取的内容、工具返回值和文件路径可能会发送给所选模型。不要把密钥放进工作目录、员工档案、命令、技能或聊天消息中。

## English

Use the folder control to select a trusted project. A session cannot enable a tool disabled for that project. File reads and Git history can be sent to your chosen model.

| Session | Editing files | Terminal commands |
| --- | --- | --- |
| 只读 / Read-only | Disabled | Disabled |
| 请求批准 / Ask (default) | Confirm each operation | Confirm each operation |
| 工作区自动 / Workspace | Automatic within the folder | Confirm each operation |
| 完全访问 / Full | Automatic within the folder | Automatic, with OS privileges |

Confirm elevation in the native dialog. A command can use the network or modify files outside the selected directory. New sessions and forks start in Ask. Restarting or reconnecting clears all grants. Permissions apply from the next send. Stop the active turn to interrupt ongoing work.

Hiring and MCP calls are unavailable in read-only chat and require independent approval in all other modes. Web tasks require a separate local review. The temporary chat grant never applies to a board or to an external service.
