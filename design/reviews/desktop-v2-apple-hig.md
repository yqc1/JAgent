# JAgent Desktop V2 · Apple 设计原则复审

**建议保留 V2 作为开发基准。** 沿用当前桌面布局、角色标记、深浅色和协作图。接入真实 Agent 与业务系统前，先解决草稿串到其他对话、角色重选覆盖配置、窄窗口焦点落到遮罩后三项问题。以下均为评审建议，原型未改动。

38 张评审画板 · 交互原型 · 组件图册

## 建议保留的设计

| 设计 | 评审判断 |
| --- | --- |
| 会话、协作、业务面板 | 同一任务有三个查看角度。左侧定位工作，中央读内容，右侧检查选中对象。处理一项业务决定时不用反复打开弹窗。保留这套空间分工。[Apple · Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos) |
| 调度、依赖、通信 | 每次只解释一种连线，避免把“可以联系”理解成“必须等它完成”。保留任务列表作为替代入口。保留角色图形，继续用图标和文字另外表达状态。[Apple · Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) |
| 角色标记与实底任务卡 | 立体标记负责辨认角色，数量、任务名和权限需要稳定的阅读背景。保持现有材质，不给消息、节点、报表增加玻璃效果。Apple 将 Liquid Glass 主要放在导航与控件层。[Apple · Materials](https://developer.apple.com/design/human-interface-guidelines/materials) |
| 人工决策和写入确认 | 用户决定是否计入 24 件在途货之前，就能看到补 94 件或 70 件的差别。计算后仍由人决定是否创建申请。保留两步之间的边界。[Apple · Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai) |

## 开发验收条件

### 1　草稿跟随原对话，防止错发

**优先级最高。** 在通信中心以本人身份给 Atlas 输入正文并附上采购单 PO-208，暂不发送。点击 Echo 发给 Nova 的出库消息旁的回复按钮。此时发送方变为 Nova，收件人变为 Echo，原正文与采购单仍然存在，发送按钮可用。另一次用库存明细复测，结果相同。只检查编辑状态，未发送任何消息。

**验收**　开始回复另一条消息时，按工作空间、发送身份、接收对象和回复目标分别暂存草稿。新对话只显示它自己的正文、引用与附件。返回原对话时原草稿完整恢复。主动转发须明确选择材料并复核接收权限。仅筛选历史记录不改变发送目标。普通切换不额外弹窗。

对应 MessageComposer、ChannelList 和 [Apple 对用户控制与数据使用的指导](https://developer.apple.com/design/human-interface-guidelines/generative-ai)。按对话暂存是针对 JAgent 的实现建议。

### 2　重复选择角色不重置已编辑的能力

在指派向导为 Iris 加选“查询实时库存”，写入自定义提示词，回到“任务与角色”再点已选中的 Iris。工具选择和提示词都会恢复角色预设。切到 Flux 再切回 Iris 也会丢失原提示词，任务目标则保留。界面已有切换角色的说明，真正缺少的是恢复修改的路径。

**验收**　再次点当前角色不产生改变。切换到另一角色时加载其合法预设，在本次编辑期间保留原角色的草稿。切回原角色可恢复修改，并重新检查当前权限。写入或外发授权不得跟随草稿恢复。若确需舍弃无法恢复的修改，再明确提醒用户。

对应 RoleCard、PromptEditor 和 [Apple · Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo)。

### 3　窄窗口的键盘焦点跟随任务详情

在 协作工作台 将可用宽度设为 1024 或 1139 CSS 像素。聚焦 T-03 后按 Enter，右侧详情覆盖画布，但焦点仍在 T-03。再按 Tab，焦点进入遮罩后的 T-04。1140 和 1366 像素宽时详情为并排停靠，此时保留画布的连续导航是合理的。

**验收**　仅在覆盖模式下，打开后聚焦详情内的可见控件，Tab 与 Shift+Tab 留在当前面板，Esc 关闭后回到原节点。停靠模式允许自由往返画布与详情。复用现有指派弹窗的焦点管理方式。

对应 DetailPanel、[Apple · Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards) 和 [Apple · Modality](https://developer.apple.com/design/human-interface-guidelines/modality)。

## 已经做对的交互

- 重新打开在途问题后，补货任务会重新等待。改为计入 24 件后，建议从 94 件更新为 70 件。
- 14 天、70 件的确认页勾选核对后按 Esc，焦点回到“检查并提交”。改成 21 天、126 件再打开，确认按钮恢复禁用，需要重新核对。
- 按系统减弱动效偏好模拟时，三条信号动画、中心轨道和角色浮动均停止。任务名、状态文字及操作入口仍保留。参见 [Apple · Motion](https://developer.apple.com/design/human-interface-guidelines/motion)。

## 评审范围

浏览了 V2 的全部 38 张画板，并在 Windows Chromium 中离线操作关键路径。测试没有连接真实模型、消息服务或 ERP。这里引用 Apple 的设计原则，未进行 macOS 原生窗口、VoiceOver、触控板或系统快捷键实机验收。后续进入 macOS 实现时，再核对菜单命令、⌘ 键提示和键盘访问。
