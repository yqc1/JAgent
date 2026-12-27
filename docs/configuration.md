# 配置和扩展

完整样例见 [team.json](../examples/team.json)。路径以配置文件所在目录为基准。配置文件可以启动本地进程，只加载可信文件。字段名拼写错误会导致启动失败。

## 选择模型

桌面用户需先[登录 GitHub 并验证自己的 API Key](github.md)，然后可以在[模型与服务](../desktop/README.md#在界面中配置模型)管理个人模型、读取列表、测试连接和按角色分配。下面的 JSON 用于 Java 宿主、CLI 及通过「加载配置文件」打开的工作区。它们与个人模型分开管理。个人模型也能直接打开[本地任务](local-tasks.md)，选择工作目录、技能和 MCP 清单。

在桌面手动输入的 API 密钥由主进程调用 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密后保存。系统安全存储不可用时，保存会报错。更换服务商或请求地址后需要重新输入密钥。个人模型的在线服务均需配置对应密钥。以下环境变量方式仅用于独立 Java、CLI 和受信任的配置文件。

每个模型别名都能被多个角色使用，角色也可以使用不同供应商。endpoint 必须是完整请求 URL。远端仅允许 HTTPS，HTTP 仅限回环地址。apiKeyEnv 填写环境变量名称，禁止把密钥写进 JSON。默认启用流式响应，后端不兼容 SSE 时设置 stream 为 false。

| provider | 接入方式 |
|---|---|
| openai | Chat Completions，默认端点为 https://api.openai.com/v1/chat/completions |
| compatible | 兼容 Chat Completions 的服务。设置 endpoint 和实际部署的模型 ID |
| deepseek | 默认 https://api.deepseek.com/chat/completions，默认关闭思考模式。显式开启时同一工具回合内可回传 reasoning_content，历史快照不保存此字段 |
| anthropic | Messages，默认 https://api.anthropic.com/v1/messages。当前支持文本及客户端工具调用 |

```json
{
  "models": {
    "local": {
      "provider": "compatible",
      "endpoint": "http://127.0.0.1:8080/v1/chat/completions",
      "model": "local"
    }
  },
  "agents": {
    "assistant": { "model": "local", "instructions": "回答简洁，指出证据来源。" }
  }
}
```

支持以下可选的生成参数。未填温度或输出上限时保留协议适配器默认行为，服务端可以施加更严格的限制。根据接入的模型选择它支持的参数。

| 配置名 | 作用 |
|---|---|
| `temperature` | 采样温度。Anthropic 接受范围按 0 到 1 校验，其他适配器按 0 到 2 校验 |
| `maxTokens` | 正整数。OpenAI 发送 `max_completion_tokens`，兼容接口、DeepSeek 和 Anthropic 发送 `max_tokens` |
| `thinking` | 仅用于 DeepSeek。布尔值，默认为关闭 |

也可不写配置文件。设置 `JAGENT_MODEL`、`JAGENT_API_KEY`、可选的 `JAGENT_PROVIDER` 和 `JAGENT_ENDPOINT` 后运行 `./jagent run --task "..." `。该方式只注册 assistant，默认没有工具，使用内存会话。

## 角色和团队

例如先定义 `fast`、`careful` 两个模型。在 `agents` 中给同一个 Agent 提供两种选择，另一个角色只允许使用 `careful`。

```json
{
  "assistant": { "model": "fast", "allowedModels": ["careful"] },
  "reviewer": { "model": "careful" }
}
```

- agents 的键就是角色 ID。角色字段有 model、allowedModels、instructions、maxSteps、tools、delegates、skills、mcpServers。未显式声明的文件、命令、MCP 工具不会自动授予。
- `model` 指定默认模型别名。`allowedModels` 额外授权可在会话与动态指派中选择的别名。省略时只使用角色默认值。模型切换不会同时改变工具、技能和角色指令。固定团队的每个步骤使用对应 Agent 的默认配置。
- `autoTeam` 允许角色在 `POST /v1/runs` 同时收到 `"autoTeam":true` 和 `employees` 名单时协调 1–4 位具名文字员工。只传开关不会派人。宿主按账号和当前授权构造名单，禁止透传浏览器提交的任意档案。下游沿用本轮模型，无独立工具权限。请保留 `delegate_tasks` 操作名。[Java 和接口示例](auto-team.md)
- delegates 列出允许委派的角色。主模型可调用 delegate_加角色名。下游有自己的系统提示词和工具清单。
- teams 包含 parallelism、failureMode 和 nodes。每个节点指定 id、agent 及可选 after。after 里的名字是节点 ID。配置支持静态团队和动态角色委派，Java API 还支持团队嵌套。
- limits 为整个任务设定 modelCalls、toolCalls、depth、parallelModels、tokens、toolResultChars、seconds。细节见[架构说明](architecture.md)。
- sessionDirectory 指向专用、可写的会话目录。省略则使用内存。团队历史只转发最近的用户问题和最终回答。

## 工作台与面板

同一个配置可以通过 CLI、Java 和桌面端载入。桌面从已注册的 Agent 中生成可指派目录，工具和技能的勾选范围受宿主配置约束。Team 和普通 Worker 仍可作为会话和面板动作的入口。

[业务示例](../examples/business.json) 在顶层 `panels` 声明字段和动作。字段支持 TEXT、MULTILINE、INTEGER、CHOICE。选择框需要非空 choices，提交到业务处理器时值均为字符串。动作中的 worker 指向已注册的角色或团队。接入自己已有的 Java 服务可以直接注册 AgentModule，详见[桌面业务接入](desktop.md#业务系统接入)。

## 工具与权限

workspace 显式选择受信任的源码目录。可以注册 list_files、read_file、search_files、write_file、edit_file。文本工具只处理 UTF-8。读写上限为 1 MiB。write_file 只允许创建，edit_file 只替换一处精确匹配。默认 readOnly 拒绝写入、命令、外部工具。confirmChanges 逐次请求审批，没有交互终端的 CLI 会拒绝需审批的操作。服务端通过[审批接口](api.md)回应。

下列是可选的顶层配置片段，命令数组的参数由宿主固定，不会对模型输入做 Shell 展开。

```json
{
  "workspace": "sample",
  "policy": "confirmChanges",
  "commands": {
    "javaVersion": ["java", "-version"]
  },
  "mcp": {
    "docs": ["java", "-jar", "/absolute/path/to/trusted-server.jar"]
  }
}
```

使用预设命令时把 `run_command` 加入角色的 `tools`。MCP 可以按单个工具授权，例如 `"tools":["docs_lookup"]`。也可以在角色内指定 `"mcpServers":["docs"]`，授予顶层 `mcp` 中名为 `docs` 的服务本次发现的全部工具。服务归属按实际注册对象判断。不要同时重复授予同一工具。需要精确控制可用工具时使用逐项授权。协作指派还可缩小角色范围。

桌面「本地任务」可另选一份[独立的 MCP 清单](local-tasks.md#换成自己的资料和扩展)。这里的 `mcpServers` 是清单中的程序定义，Java 项目配置里的角色字段 `mcpServers` 是服务名列表。

MCP 通过 stdio 连接，支持初始化、分页 tools/list、tools/call、ping 和取消通知。远端名中的标点会转换为下划线，再添加服务器名前缀，例如 docs_lookup。Java 接入可显式传入子进程需要的环境变量。默认不继承模型密钥。当前不实现 MCP 的远程 HTTP 传输、resources 或 prompts。

skills 顶层字段指向可信目录，每个直接子目录内放一个 SKILL.md。角色通过 `"skills":true` 开启。当前识别简单的单行 name 和 description，启动时创建索引，匹配后用 open_skill 将正文加载进模型上下文。不会自动执行脚本。通过工作台动态指派时，内置技能索引和参数枚举只保留所选条目，移除 open_skill 后也不会附加索引。目录在启动时加载，改动后请重新加载服务。任务会记录所选技能的内容版本，版本不一致需重新指派。参见[示例](../examples/skills/review/SKILL.md)。

## Spring Boot

在根目录执行 `./mvnw install`，添加 `dev.jagent:jagent-spring-boot-starter:0.10.0`。本次验证使用 Spring Boot 3.5 系列。

```yaml
jagent:
  provider: deepseek
  model: deepseek-flash
  api-key: ${JAGENT_API_KEY}
  instructions: 用中文回答，必要时查询订单。
```

```java
@AgentTools
public class OrderTools {
    @Action(value = "按编号查询订单", risk = Tool.Risk.READ)
    public String status(@Arg("id") String id) {
        return "A100".equals(id) ? "已发货" : "未找到";
    }
}
```

引入 `dev.jagent.spring.AgentTools`、`dev.jagent.tools.Action`、`dev.jagent.tools.Arg` 及 `dev.jagent.core.Tool`。注入 Agent 和 SessionStore 即可调用。未配置模型时不会创建默认 Agent。自定义 Model 或 Agent Bean 优先。通过 Tool、AgentPlugin Bean 或显式标记的 @AgentTools 组件贡献工具。starter 不会自动启动 HTTP 服务或将普通 Spring 方法暴露给模型。
