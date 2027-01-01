# 从业务单据到协作交付

一线人员可以直接从单据开始操作。桌面端和 Vue 工作台共用 Java 的字段定义、单次审批、组队约束和任务板。示例中的订单、差旅和采购申请都使用虚构数据。

## 接入业务宿主后核对数据

以下操作使用独立的业务宿主。个人桌面首次打开时只有主 Agent，业务面板、角色和数据由接入方提供。

| 入口 | 操作 | 可核对的结果 |
| --- | --- | --- |
| Vue 示例 → 单据复核 | 选择成都 BX-1043，点「问财务助手」，问「这张单还缺什么？」 | 回复对应 1,260 元的成都单据。切换单据时，草稿、建议和回答各自保留 |
| Vue 示例 → 单据复核 | 点「组队核对」→「生成分工」→「创建并执行」，回答项目归属并通过上游复核 | 财务汇总员读取核对员的交付，最终意见再次交给人复核 |
| Vue 示例 → 单据复核 | 在备注中写“项目编号”，留空项目并提交。再选择有效项目 | 第一次定位项目字段，未创建审批。第二次展示业务变化与依据。允许后返回 `FS-BX-1043` |
| 订单售后宿主 → 订单售后 | 选择 JA-1047，点「问这张单」或「组队核对」 | 按缺少配件核对装箱清单。组队仅给出处理建议，登记工单需要另行批准 |
| 库存宿主 → 任务分工 | 输入“核对库存和在途采购，整理一份补货建议” | 库存、需求和在途核对可并行。三项交付齐备后生成建议，最后复核 |
| 采购宿主 → 采购申请 | 输入 PO-652、机械键盘、3、149.99 和到货日期 | 服务端算出 ¥449.97。三位小数会提示单价错误。重复提交相同编号和内容，返回已有申请 |

![桌面采购单及审批依据](images/desktop-purchase-review.png)

## 一个方法生成两端的操作面板

依赖 `dev.jagent:jagent-business:0.12.0`。在仓库根目录执行 `./mvnw install` 可以安装到本机 Maven 仓库。为方法和参数写明稳定的标识，前端就不依赖编译器保留的参数名。

```java
import dev.jagent.business.AgentAction;
import dev.jagent.business.Catalog;
import dev.jagent.business.annotation.Field;
import dev.jagent.core.Tool;
import java.math.BigDecimal;

public final class QuoteService {
    @AgentAction(id = "quote", name = "采购试算", label = "计算合计",
            description = "根据数量和单价试算，不创建申请",
            risk = Tool.Risk.READ, approval = false)
    public String calculate(
            @Field(id = "quantity", value = "数量") int quantity,
            @Field(id = "price", value = "单价") BigDecimal price) {
        return price.multiply(BigDecimal.valueOf(quantity)).toPlainString();
    }

    public static Catalog create() {
        return Catalog.builder().actions(new QuoteService()).build();
    }
}
```

`Catalog` 登记面板和工具定义。将它交给 [Backend](../jagent-server/src/main/java/dev/jagent/server/Backend.java) 及应用已有的服务入口，在桌面业务面板列表或 `<JAgentPanel panel-id="quote" />` 中使用。要让某个 Agent 调用，构建该角色时显式传入 `.tools(catalog.tools())` 或挑选所需工具。不要将全部写入动作授予所有角色。Spring Boot 项目可在实现类加 `@dev.jagent.spring.AgentTools`，默认自动配置会收集带有 `@AgentAction` 的方法。自定义了 Catalog 或 Agent 时，由宿主负责对应的注册和授权。

- `@AgentAction` 只处理公开实例方法。默认生成同名操作面板和工具，默认风险为 `WRITE`，要求审批。`tool = false` 可仅提供面板，`panel = false` 可仅提供工具。返回字符串会直接使用，其他返回值序列化为 JSON。
- `@Field` 支持 `String`、`choices`、`multiline`、枚举、布尔、`int`、`long`、`BigDecimal` 与 `LocalDate`。可选参数使用 `required = false` 和可空类型。省略参数 id 时需启用 `-parameters`。传输层使用字符串，避免前端数值精度丢失。
- `Tool.Preview` 和 `RunContext` 可注入方法参数，前端和模型不能设置。自定义业务校验使用 `OperationPanel.FieldError`，例如 `new FieldError("price", "单价最多两位小数")`。面板请求失败会收到 422 和字段标识。
- 复杂的多动作、记录查询和流程图仍可用 `OperationPanel.builder(...)`。已有系统可用 [Vue 插槽](../sdk/vue/README.md#业务扩展与样式) 替换字段、结果和审批内容。桌面的自定义展示使用构建时注册的受信任组件。

[PurchaseRequests.java](../jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java) 展示完整的写入示例，包括金额精度、重复申请、预演和回执。[BusinessActionsTest.java](../jagent-business/src/test/java/dev/jagent/business/BusinessActionsTest.java) 验证两条入口的行为。

## 业务数据与审批

1. 宿主给出 `record = {panelId, recordId, title?}`。`title` 仅用于界面。单据提问沿用注册的助手，示例为 `finance`。关联记录的提问不共用普通会话，仅允许读取类工具，并保留宿主策略限制。SDK 不会抓取页面内容，也不会携带其他表单值。
2. 服务端通过 `.lookup(...)` 和 `.assistant(...)` 绑定记录及角色。请按当前用户与租户查询，在每次读取和写入时重查权限。面板选择器、禁用字段和工具显隐仅控制交互。
3. `BusinessActions.Reviewer.review` 或 `.reviewedAction(...)` 的预演必须只读、可重复。返回摘要、版本、字段变化与业务依据。未提供自定义 Reviewer 的注解方法只显示输入内容，无法推断数据库中的旧值。
4. 预演通过后，审批绑定本次运行和确切参数。宿主策略拒绝时不能继续。执行前重新取得预演，内容已变则中止。业务方法应在数据库事务中再次核验权限和版本，用业务唯一键保障幂等，成功后返回回执。
5. 协作复核与真实的业务写入是两次独立决定。「通过复核」只放行下游任务或交付。要真正登记工单、送审或新建申请，请回到业务面板核对变更。

### 刷新正在编辑的单据

手头有一张售后单，你正在写客户反馈。同事也可能在登记工单。点 **刷新业务数据**，没编辑过的字段跟随最新记录。自己改过的字段按单据保留，切换到同一面板内的其他记录再切回来仍可继续。只读分析成功后也会刷新。

如果两个人改了同一个字段，会在输入框下方显示最新值。选择 **采用最新值** 可以替换自己的输入。选择 **保留我的输入** 会将当前输入留在草稿。每一处差异核对完后才能继续操作。选择本身不提交单据，也不代替审批。

这些草稿只存在于当前打开的面板。退出面板或关闭窗口前请处理需要保留的内容。刷新失败时先重试。记录不再可用时，请重新选择，已移除记录的草稿不会填到其他单据。

单据更新后，之前的分析和桌面单据助手的回答会标出它们基于旧记录。要查看最新结论，请重新分析或提问。刷新本身不会再次调用模型。

在 [Vue 业务面板](../sdk/vue/README.md#同事修改了同一张单据) 点击 **刷新面板** 也可逐字段核对。差旅示例里的列表和表单使用同一份刷新结果。核对前，组件会暂停回填和提交。

### 将操作绑定到选中的记录

如果面板中有一个必填文本字段就是记录编号，在 `OperationPanel.builder(...)` 上声明 `.field(OperationPanel.Field.text("orderId", "订单编号", "JA-1047")).recordField("orderId")`。每条记录的 `values.orderId` 必须与 `Item.id` 一致。没有这类字段的表单无需声明绑定。参见 [售后](../jagent-server/src/main/java/dev/jagent/server/AfterSales.java) 和 [差旅](../jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java) 示例。

桌面端和 Vue 组件选中记录后会锁定该编号。执行操作时，除了 `fields`，还会发送 `record`，只包含 `panelId` 和 `recordId`。Java 会按宿主的查询接口重新核对目标。编号不符会在创建运行和审批前返回字段错误。老客户端省略 `record` 时仍走原有表单流程。宿主仍需独立检查访问权限，在执行写入时核对数据版本并防止重复写入。

## 任务分工

![在当前单据上生成分工](images/vue-plan-record.png)

- `BoardLibrary.plan` 是业务拆解的扩展点。离线售后、库存与差旅各自提供规则，通用实现根据角色目录提出建议。可用“分两步”“拆分为 3 项任务”等明确数量。每轮 2 至 6 项。如果固定业务流程无法满足指定数量，会要求调整目标。系统不会静默裁掉必要的复核。
- 选择本地规划只做分工预览。不选择模型就不会触发模型规划。只有宿主提供 `planners` 别名且用户主动选择，才会把目标和可选角色的标识、名称、专长发送给模型。当前记录、业务字段、凭据、会话历史和工具定义不会自动加入该请求。用户自行写入目标的内容会一并发送。
- 模型只能建议角色、标题、工作重点和前序依赖。Java 校验角色与依赖关系，依据角色默认配置授予只读或草稿工具。预览中可调整模型、标题、提示词、工具、技能、调用次数上限与分钟数。技能需要的工具必须显式勾选。
- 「仅创建任务」将整组置为待接收，适合继续调整角色或权限。「创建并执行」会启动已就绪任务，后续步骤按依赖和复核条件推进。配置了真实执行模型时，即使本地规划，执行任务也可能计费。手动指派额外敏感工具仍需重新确认。
- 任务板按版本和命令编号提交。任何一步校验失败，整组任务不会落盘。新工作区由宿主先创建，创建空间和提交任务是两次请求。遇到写入超时请刷新工作区并核对，避免盲目重发。

## 运行边界

示例使用进程内业务数据，重启服务会重置。生产系统自行处理身份认证、租户隔离、数据库事务、审批身份、审计留存和原系统深链接。当前记录只是对服务端资源的引用。其他角色要读取真实业务数据，仍需要宿主提供经授权的业务能力。组内通信限制作用于任务收发，任务板的成员访问权由业务网关控制。

更多实现见 [差旅示例](../jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java)、[API](api.md)、[动态协作](collaboration.md)和[验证记录](verification.md)。
