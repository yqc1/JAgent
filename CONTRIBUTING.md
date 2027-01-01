# Contributing to JAgent

Read our [community guidelines](CODE_OF_CONDUCT.md). Small, reproducible contributions are especially welcome. Describe the user-visible behavior, the synthetic input, and how to verify it. Public discussions and pull requests can be in English or Chinese.

- **Start with a failing test.** Use in-process Java workers or the local HTTP fixtures. No provider keys are required. Use latches and timeouts for concurrency tests.
- **Keep the boundary explicit.** A workflow should declare its tools, skill versions, dependencies and whether repeating it is safe. Treat changes to stored snapshots and API routes as compatibility work.
- **Choose an entry point.** Try a new business example with conflicting records, a keyboard navigation fix, or an adapter that preserves the caller's existing UI. The [playground guide](docs/playground.md) includes the local build commands.
- **Before sharing**, remove personal workspaces, secrets and real customer records. Use the [private security channel](SECURITY.md) for vulnerabilities.

# 参与开发

需要 JDK 21。先在项目根目录运行 `./mvnw clean verify`，Windows 用 `.\mvnw.cmd clean verify`。测试使用本地 HTTP 夹具和临时目录，无需配置云端账户。

## 提交前

1. 把行为变化写成可独立运行的测试。并发测试用屏障或锁存器控制顺序，设置超时。
2. 保持依赖方向。核心模块不得依赖具体模型、工具、传输层或 Spring。新增依赖需说明用途和替代方案。
3. 保留已有事件名称、HTTP v1 路径和会话 JSON 的兼容性。更改存储格式时添加旧快照读取测试及迁移说明。
4. 提交示例时使用合成数据。不要提交密钥、模型文件、个人工作目录、终端日志或对话历史。
5. 改动用户接口时同步更新 README、示例和相关文档，运行 `./jagent demo --worker lead --trace`。

## 桌面回归

使用 Node.js 24 和完整 JDK 21，完成根目录 Maven 构建后执行以下命令。Electron 启动和窗口测试需要图形桌面环境。本机验证环境为 Windows x64。

```sh
cd desktop
npm ci
npm run format:check
npm test
npm run build
npm run test:e2e
```

测试会创建临时工作区，分别连接离线服务、本机模拟模型和独立 Java 业务示例。设置环境变量 `JAGENT_TEST_SCREENSHOTS=1` 可在 `desktop/test-results` 查看主要界面。不要把测试工作区或密钥提交到仓库。界面以 V2 设计规范 为基准，发布前复核[验收记录](docs/verification.md)。

### 只验证办公室

完成 Maven 打包、桌面依赖安装和 `npm run build` 后，在 `desktop` 目录执行 `npm run test:office`。它覆盖首次演练、工位与交接回放、任务记忆、断线恢复、交接输入和上游交付截取。涉及登录或模型配置时，再执行 `node tests/access.mjs`。两者均使用临时数据，无需真实模型密钥。查看[演练与截图说明](desktop/README.md#从源码验证办公室)。

在 IntelliJ IDEA 中打开当前工作树根目录的 `pom.xml`，从 Maven 工具窗口运行 `verify`。知识库中的两项 Git 历史测试需要完整历史和项目的合并记录。若这两项被跳过，先检查 `git rev-parse --is-shallow-repository` 和 Surefire 报告中的跳过原因。

## Vue 3 回归

根目录完成 Maven 打包后，在 `sdk/vue` 目录使用 Node.js 24 运行以下命令。无头浏览器使用本机 Chrome 或 Chromium，必要时设置 `CHROME_PATH`。默认验收不需要模型密钥。

```sh
npm ci --ignore-scripts
npm run verify
npm run test:consumer
```

变更 `sdk/shared` 时也应执行桌面回归。组件接口变更需同步业务示例、类型声明和 [SDK 手册](sdk/vue/README.md)。请保留在已有表单、窄屏容器和多租户切换场景中的测试。

## 扩展点

- 新供应商实现 `Model`，在 `jagent-models` 增加协议测试，覆盖错误、断流、分片和用量。
- 新工具优先使用 `Tool.of` 或 `@Action`，准确声明风险，验证参数和操作范围。
- 新协作策略实现 `Worker`，通过 `RunContext.child` 进入子任务，维持预算、取消和事件路径。
- 存储适配器实现 `SessionStore`，验证同会话独占写入、失败不提交、分支独立和并发读。

本地打包产物和未发布的 Maven 坐标只供开发使用。请将复现步骤、预期行为和实测结果放在变更说明里。
