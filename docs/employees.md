# 我的员工

[English guide](#english) · [桌面端入门](desktop.md) · [免登录试用转填](https://yqc1.github.io/JAgent/?lang=zh#try)

个人工作区一开始只有主 Agent。只有你确认后，员工才会进入名册。可以在「我的员工」查看、编辑或移除他们。应用附带的离线演练与个人名册分开。

[![新工作区的员工入口和三类网页任务](images/desktop-employees.png)](images/desktop-employees.png)

## 让主 Agent 创建员工

个人会话的主 Agent 有两个名册工具。说「帮我创建一位 Git 日报助理」时，模型可用 `create_employee` 拟定档案。只有你批准后，Java 才会保存。模型说「已创建」本身没有任何写入效果。确认成功后可以从会话里的创建回执进入名册。说「查看员工名册」可用 `list_employees` 查询本地员工姓名与启用状态，详细职责和网页员工请到「我的员工」查看。

员工可以查阅当前工作目录里的文件、环境和 Git。写文件或运行终端命令需要单独确认。创建日报助理不会设置后台定时器。[用一个仓库试完整流程](local-tasks.md)

## 先创建一个周报助理

1. 对主 Agent 说「帮我建个周报助理，负责整理本周进展、风险和下周计划。」也可以选择「我的员工 → 创建员工」。
2. 核对名称、职责、关键词和工作要求。确认无误后点「确认创建员工」。需要修改可先拒绝，再请主 Agent 调整或通过手动表单填写。手动创建时清空关键词，可以设为仅点名时参与。
3. 说「整理一下这周的进展，周一上线搜索，周五复盘。」看一眼输入区下方列出的人和最少调用次数。也可以说「@周报助理 整理这三项交付」。
4. 点击「本次主 Agent 独立处理」可跳过本条消息的派发。点「接手编辑」会请求停止本轮，保留问题供你调整。已经发出的模型请求仍可能计费。

[![核对员工职责、关键词和工作要求](images/desktop-employee-setup.png)](images/desktop-employee-setup.png)

**输入时的快捷建议**来自本机规则。发送创建请求会调用当前模型。例如输入「我每周五都要整理工作进展」时可能出现「查看建议」。忽略、关闭或取消都不会创建员工。普通文字对话仍会交给当前模型，请避免粘贴凭据。

**匹配方式**是本地关键词和名称。自动协作匹配请求开头的关键词，建议在第一行写任务，把材料放到下一行。指定员工时，把 `@员工名称` 放在开头，比关键词优先。用空格分隔多个点名，如 `@成本分析师 @风险顾问`。关闭自动协作会关闭本地员工的自动派发。最多四人，匹配不到由主 Agent 自己处理。网页工作用单独的精确接活用语或点名进入本机流程。

**权限和费用**　模型会收到本条消息和所选职责。多人协作时，主 Agent 先规划，每位员工接收本项任务和指定的前置报告。员工共用本轮模型和目录权限，可使用工作区实际开放的本地工具，不直接获得历史会话、网页、员工名册或 MCP 服务。主 Agent 在原会话汇总。单人至少调用两次，多人至少为人数加两次。工具调用会增加费用。停用或编辑影响之后的派发，正在运行的任务要单独停止。[调度细节](auto-team.md)

**从 0.10 升级**　同账号的名册跨目录共享，会话和草稿按工作区区分。旧名册在首次使用时导入。同一人的同义大小写关键词会合并。多位员工的重复关键词、受损记录或疑似凭据会触发核对，原档案保留在本机。点「我的员工」核对再继续，冲突词不会自动分给任何一方。导入成功后可以重新编辑关键词。

## 只有业务系统的网址和账号

先点「我的员工 → 用示例试一遍」。按「开始练习 → 继续设置目标 → 核对工作范围 → 确认创建员工」走完示范。点「读取授权列」，选第二笔订单，点「预览填入」。核对青屿咖啡、门店和跟进备注后再确认。这个练习在本机使用虚构数据，禁用提交，也不访问外部网站或模型。

| 工作 | 启动方式 | 范围 |
| --- | --- | --- |
| 查询汇总 | 整理订单日报 | 读取当前页已选列，按所选字段统计数量，最多 50 行 |
| 表单录入 | 登记客户 | 逐项填入或粘贴带标签的资料，先预览，只填空白字段 |
| 跨系统转填 | 登记订单跟进 | 用你指定的字段映射，把选定的一行转成目标草稿 |

| 选择来源列及目标字段 | 在填入前核对 |
| --- | --- |
| [![转填映射](images/desktop-web-map.png)](images/desktop-web-map.png) | [![确认填入](images/desktop-web-review.png)](images/desktop-web-review.png) |

### 接入自己的系统

1. 在「我的员工」选择一种工作，或说「帮我建个网页员工，统计订单日报」。填写名称、接活用语及有权使用的 HTTPS 站点。仅打开和记住站点入口，包含域名及非默认端口。不要粘贴登录链接、令牌、账号、密码或验证码。
2. 点「打开业务窗口」。在独立窗口自行登录并打开目标页面，回到 JAgent 手动识别。每个系统使用独立的临时浏览会话。关窗后再次使用需重新登录。
3. **限制范围**。每个页面最多选 12 列或字段。转填时需要逐一核对来源列。检查站点、名称和映射，再确认创建。下次点击「交给他做」或在个人会话说接活用语。网页员工不会在后台定时工作。
4. 查询可以在原站点筛选后重新读取。[查看汇总示例](images/desktop-web-summary.png)。表单可以在对话中按下面的格式提供资料。请确认输入区明确显示「仅在本机处理」，再运行。

```text
登记客户
客户名称：青屿咖啡
来源渠道：门店
跟进备注：周五回访
```

5. **提交前核对原网站**。预览两分钟内有效，一次确认只用一次。转填前会重读来源行，并在网页内部核对目标表单及周围的记录标识、选择器和只读控件。JAgent 不点击提交，但输入和切换选项会触发网站自己的逻辑，可能自动提交、保存或通知他人。只在已获授权且确认行为可接受的页面操作。

### 失败时怎么处理

- 没识别到字段时，检查是否已经登录。当前支持同源登录、单张有表头的标准 HTML 表格，以及有标签的文本、数字、日期、单选下拉和多行输入框。跨域单点登录、弹窗、嵌入框、画布、自定义组件、虚拟列表和无限滚动不在支持范围内。不会自动翻页。
- 原网页改版、刷新、换单或选项变化后，重新读取或「重新示范」。如果表单还包含账号、凭据或附件，或数字、日期尚未输完，请改用手动填写。若填入期间网站改变了表单，可能已写入部分字段。先核对原网页，切勿直接重试。不能识别只保存在网站内部脚本中的记录切换。
- 在员工档案中只保存设置、字段信息和页面指纹。网页员工的设置保存在本机浏览器存储中。本地员工名册保存在账号数据目录下的 `inference/employees.json`。这些文件没有单独加密。请不要在职责、关键词、字段名、网址里写入秘密。普通会话会使用配置的模型，本机识别无法保证发现每一种敏感内容。真实业务网站仍会和自己的服务及第三方资源通信。

## English

**Start with one main agent.** Open **我的员工 → 创建员工** to add an assistant. In chat, a tool-capable model can also call `create_employee` to propose a brief. The employee shares [the active folder’s tools](local-tasks.md#english) after confirmation. Supply a name, a brief, optional trigger phrases and rules. Use **确认创建员工** to approve. For English work, set exact keywords or use `@Name` at the start of your request. Suggestions currently use local Chinese rules. No suggestion creates a profile on its own. [Planner, isolation and cost](auto-team.md)

**Try a web assistant.** [Use the online simulation](https://yqc1.github.io/JAgent/?lang=en#try), or choose **我的员工 → 用示例试一遍** in the desktop. The desktop has three modes. Read and group selected table columns, fill a form from labelled values, or map one row between two systems. The built-in practice websites use fictional data and do not contact a model.

For a real site, enter its HTTPS origin, open the separate business window and sign in there yourself. Navigate to a standard table or labelled form. Select fields, check the mapping, then create the assistant. On every run, review the proposed values before allowing a fill. The desktop rechecks the selected source row. Inside the destination page it compares the form and surrounding record context, including selectors and read-only fields. A form that contains login inputs or attachments may require manual entry. Previews expire after two minutes and are single-use.

- **Supported** — one visible standard table with a header, up to 50 rows on the current page, up to 12 selected fields per page. Text, date, number, textarea and single-select controls. Same-origin navigation only.
- **Limits** — no cross-origin SSO, popups, embedded frames, custom widget drivers or automatic pagination. A site's private application state may change without a visible DOM change. Inspect the destination yourself.
- **Side effects** — JAgent does not press Submit. A website may autosave, submit or send notifications in response to a field change. If the page changes during a fill, earlier fields might already be set. Check the original site before retrying.
- **Data** — desktop web operations stay out of the model path. The website itself still makes network requests. Settings, field labels and page fingerprints are kept locally. Employee profiles are not an encrypted secret store. Never paste credentials, signed links or private business records into chat. Desktop website access is separate from the [Vue SDK](vue.md).
