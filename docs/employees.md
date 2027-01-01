# 我的员工

[English guide](#english) · [桌面端入门](desktop.md) · [本地权限](local-tasks.md)

新账号只有主 Agent。数字员工由你保存，只有经过确认的员工才能被指派。可随时编辑、暂停或移除他们。

## 让主 Agent 创建员工

你可以直接说「我每天都要看 Git，再整理进展给组里。帮我建个专门做这个的员工。」支持工具调用的主 Agent 会通过 `create_employee` 提交档案。[检查名称、职责和要求](images/desktop-hiring.png)后确认。拒绝会关闭此次提议，聊天文字本身不会写入名册。也可以在「我的员工 → 创建员工」直接填写。员工只按需执行，创建档案不会开启定时器。

## 先创建一个周报助理

新会话里点「创建第一位员工」，选择「周报助理」即可填入一份可编辑的示例。核对名称、职责、工作要求和参与方式后再确认。此前输入的消息保留在原处，创建和取消都不会把消息发给模型。你也可以从空白档案开始。

为员工填写日常职责，例如「提炼本周完成事项、未解决问题和下周计划」。在工作要求里写明「每个事实标明来源。日期不明确的单独列出」。接下来把目标告诉主 Agent。打开「自动协作」后，主 Agent 根据上下文和角色判断分工，无需复述档案里的固定短语。选择「仅点名时参与」的员工，需要显式使用 `@员工名`。

## 指定这次由谁参与

在「我的员工」点「在会话中点名」，或在输入框点 `@`，从名单选择一位本地员工。已有的草稿会保留。也可以在开头输入 `@` 和名字的一部分，用方向键选择，Enter 确认，Esc 收起。再点一次 `@` 可以继续添加，最多 4 位。

例如输入 `@周报助理，@交付复核员，整理本周工作，核对哪些改动已发布。` 发送前核对输入框下方的名单。点名只限定主 Agent 可以指派的人选，实际分工取决于任务。选人不会自动发送或开启协作。网页员工需要单独点名，引用知识时请按本轮授权范围操作。

中文输入法的全角 `＠` 也可点名。草稿会记住当时所选的员工。若档案的身份、名称、职责或工作要求发生变化，发送会暂停。点「选中原点名」，删除该名称，再从名单选择。

委派时主 Agent 提供任务和必要资料。员工得到自己的档案、分工和依赖的上游报告，不会自动收到整个历史对话。修改档案或停用员工会使该员工尚未执行的旧分工失效。已执行的操作需要自行核实。

## 只有业务系统的网址和账号

网页员工适合读取表格、把资料填入表单、在两个业务系统间转填。直接从「我的员工」选择工作类型。自动协作只把允许参与的员工名称、职责和工作类型提供给所选模型，最多 100 位。站点、登录状态、选中的表头、字段与映射保留在本机。名称和职责里请勿包含网站、凭据或业务数据。

主 Agent 可在会话里推荐网页员工，点「在本机继续」后再由你打开业务窗口。也可以直接使用 `@员工名`。若输入包含实际表单资料，请使用工作窗口，或确认输入区已经出现「仅在本机处理」。普通会话内容会发送给模型。重新配置或移除员工会让旧交接卡失效。

### 接入自己的系统

1. 在「我的员工」选择一种工作，或说「帮我建个网页员工，统计订单日报」。填写名称、职责及有权使用的 HTTPS 站点。仅打开和记住站点入口，包含域名及非默认端口。不要粘贴登录链接、令牌、账号、密码或验证码。
2. 点「打开业务窗口」。在独立窗口自行登录并打开目标页面，回到 JAgent 手动识别。每个系统使用独立的临时浏览会话。关窗后再次使用需重新登录。
3. **限制范围**。每个页面最多选 12 列或字段。转填时需要逐一核对来源列。检查站点、名称和映射，再确认创建。下次点击「交给他做」或在个人会话用 `@员工名` 点名。网页员工不会在后台定时工作。
4. 查询可以在原站点筛选后重新读取。表单可以在对话中按下面的格式提供资料。请确认输入区明确显示「仅在本机处理」，再运行。

```text
@客户登记助理
客户名称：青屿咖啡
来源渠道：门店
跟进备注：周五回访
```

5. **提交前核对原网站**。预览两分钟内有效，一次确认只用一次。转填前会重读来源行，并在网页内部核对目标表单及周围的记录标识、选择器和只读控件。JAgent 不点击提交，但输入和切换选项会触发网站自己的逻辑，可能自动提交、保存或通知他人。只在已获授权且确认行为可接受的页面操作。

### 失败时怎么处理

- 没识别到字段时，检查是否已经登录。当前支持同源登录、单张有表头的标准 HTML 表格，以及有标签的文本、数字、日期、单选下拉和多行输入框。跨域单点登录、弹窗、嵌入框、画布、自定义组件、虚拟列表和无限滚动不在支持范围内。不会自动翻页。
- 原网页改版、刷新、换单或选项变化后，重新读取或「重新配置」。如果表单还包含账号、凭据或附件，或数字、日期尚未输完，请改用手动填写。若填入期间网站改变了表单，可能已写入部分字段。先核对原网页，切勿直接重试。不能识别只保存在网站内部脚本中的记录切换。
- 在员工档案中只保存设置、字段信息和页面指纹。网页员工的设置保存在本机浏览器存储中。本地员工名册保存在账号数据目录下的 `inference/employees.json`。这些文件没有单独加密。请不要在职责、工作要求、字段名、网址里写入秘密。普通会话会使用配置的模型，本机识别无法保证发现每一种敏感内容。真实业务网站仍会和自己的服务及第三方资源通信。

## English

A new workspace contains only the main agent. Describe recurring work and ask to create an assistant. Review and confirm the proposal, or add a profile in **我的员工**. Automatic collaboration considers enabled duties in context. Use `@Name` to narrow the choice or disable automatic collaboration for direct handling. Creation does not start scheduled work.

Choose **在会话中点名** on a local employee's card or click `@` in the composer to add them to your draft. You can also type a leading `@` and part of a name. Use the arrow keys and Enter to pick a person or Esc to dismiss the list. Check the names before sending. Selecting up to four candidates leaves delegation to the main agent and never sends the draft or enables collaboration automatically.

For a website, select a table read, form fill or transfer. Enter the trusted HTTPS origin, sign in personally in the separate window and choose up to 12 fields per page. Review the source, target and mappings. An enabled web profile shares its name, duties and operation type with the model. Enter confidential data directly in the business window. Local recognition cannot detect every sensitive message.

Web operations require confirmation on this computer. A preview expires after two minutes and is single-use. Source data and the target page are checked again before filling. JAgent does not click Submit. Sites may save, submit or send notifications as soon as fields change. If the page changes during filling, verify the record before retrying.

Supported pages use standard labeled HTML fields or one table with headers. Cross-origin single sign-on, popups, iframes, canvas controls, virtual lists and pagination are outside the current scope. Closing the business window ends that temporary browser session. Editing the approved recipe or removing the employee invalidates older handoffs.
