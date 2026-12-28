# Verification and release boundaries

The standard checks run without a cloud model. [CI](https://github.com/yqc1/JAgent/actions/workflows/ci.yml) runs Java tests on Windows and Linux, then exercises the Vue SDK, the recorded tour, the desktop build and the runnable playground on Linux. Hidden Windows Electron tests cover sign-in, a direct chat, parallel analysis, dependent work, saved reports, local file and shell access, employee creation, roster migration and the two built-in exercises. The full desktop end-to-end suite is an additional local check.

## Local tools and hiring

After building Java and the desktop, install Git and Bash (Git for Windows includes both) and run `npm --prefix desktop run test:workspace`. This uses a hidden Electron window, a loopback model fixture and a throwaway repository. It checks employee proposals, approvals and rejections, persistence, automatic delegation, folder changes, Git history, file operations, terminal confirmation, read-only mode and migration from a previous roster. The Java tests also exercise the installed shells when available.

For an optional paid end-to-end check, pass `DEEPSEEK_API_KEY` and `JAGENT_ALLOW_DEEPSEEK_TEST=1` to the test process, then run `npm --prefix desktop run test:workspace:deepseek`. The check sends a fictional employee request and sample Git data to DeepSeek. It approves the proposal in a temporary profile, selects a temporary repository in read-only mode and compares the returned short hash with the local commit. It does not approve shell or file changes. Keep the key out of source files, terminal history and logs.

## Main-agent collaboration

After building Java and the desktop, run `npm --prefix desktop run test:employees` and `npm --prefix desktop run test:auto-team`. These use hidden Electron windows, isolated temporary profiles, synthetic pages and a loopback model fixture. Check for explicit creation, the absence of unapproved roles, concurrent work, dependency handoff, cancel/edit across navigation, no model requests for the three web workflows, stale source rows, changed target records and single-use approvals. The browser walkthrough also tests changing the source between preview and confirmation.

An optional paid check requires a dedicated disposable test profile with an empty employee directory and one DeepSeek model. Set `JAGENT_DS_PROFILE` to the profile directory and `JAGENT_ALLOW_DEEPSEEK_TEST=1`, then run `npm --prefix desktop run test:auto-team:deepseek`. The test creates and removes three test profiles through the UI. Test conversations and usage remain. Keep all provider credentials outside this repository.

## Reproduce the release checks

Use JDK 21, Node.js 24, npm and a local Chrome or Chromium. Set `CHROME_PATH` if needed. In PowerShell use `.\\mvnw.cmd` and `.\\jagent.cmd`.

```sh
./mvnw -B -ntp clean verify
./jagent demo --worker lead --json
npm --prefix sdk/vue ci --ignore-scripts
npm --prefix sdk/vue run build:tour
npm --prefix sdk/vue run test:tour
npm --prefix sdk/vue run verify
npm --prefix sdk/vue run test:consumer
java scripts/AssemblePlayground.java
java -jar dist/jagent-playground.jar --proof --json
java -jar dist/jagent-playground.jar --stock-proof
java -cp dist/jagent-playground.jar examples/Quote.java
npm --prefix sdk/vue run test:playground
npm --prefix desktop ci --ignore-scripts
npm --prefix desktop run format:check
npm --prefix desktop test
npm --prefix desktop run build
java scripts/StageMaven.java sdk/vue/tour-dist/maven
npm --prefix sdk/vue run stage:spring
starter="$(cat dist/spring-consumer.txt)"
npm --prefix "$starter/web" install --ignore-scripts --no-fund --no-audit
npm --prefix "$starter/web" run build
./mvnw -B -ntp -f "$starter/pom.xml" package
npm --prefix sdk/vue run test:spring
```

To test the desktop windows, run `npm ci` with install scripts enabled inside `desktop`, run `npm run build` then `npm run test:e2e` on a graphical development machine. Use `npm run package:win` on Windows x64 to build and self-test a portable application. Run `npm run test:access` for just the sign-in and provider checks. It first opens the production build with a blank profile and checks that it rejects workspace operations. A separately bundled test host in a temporary directory then supplies a fake identity and a loopback model for the positive paths. The portable build only includes the production host and view. The [desktop guide](../desktop/README.md) describes live model checks and potential cost.

## What to look for

| Check | Evidence |
| --- | --- |
| Desktop evidence, blocked stale approval, task scope and saved question | [Electron review](../desktop/tests/review.mjs) |
| Desktop login, failed verification, profile separation, credential reset, sign-out and resume | [Access rules](../desktop/tests/access.test.ts) and [Electron + Java integration](../desktop/tests/access.mjs) |
| GitHub identity, cancellation, minimum polling interval and denied scopes | [Offline protocol tests](../desktop/tests/identity.test.ts) |
| Reading the new receipt without repeating inventory | [StockReviewTest](../jagent-examples/src/test/java/dev/jagent/examples/StockReviewTest.java) |
| Java waits, restart and new browser origin | [Recovery check](../sdk/vue/tests/restart.mjs) |
| Independent Spring app, two sessions and draft checks | [Spring integration](../sdk/vue/tests/spring.mjs) |
| Text-only AG-UI through the floating assistant | [Protocol check](../sdk/vue/tests/agui.test.ts) and [browser check](../sdk/vue/tests/agui-widget.mjs) |
| Atomic team creation and stale grants | [TeamPlanTest](../jagent-server/src/test/java/dev/jagent/server/TeamPlanTest.java) |
| Diamond-shaped dependency graph, denied work and skill drift | [ReworkPlanTest](../jagent-team/src/test/java/dev/jagent/team/board/ReworkPlanTest.java) |
| Both project choices, all rerun roots, unchanged artifact ID and rejected stale review | [EvidenceReviewTest](../jagent-examples/src/test/java/dev/jagent/examples/EvidenceReviewTest.java) |
| Real UI, same-origin SSE and separate approval in a standalone JAR | [Playground check](../sdk/vue/tests/playground.mjs) |
| Floating assistant, host extension slots, user decision, draft mutation, touch and keyboard input | [Widget check](../sdk/vue/tests/widget.mjs) |
| Clean Vue installation, packaged declarations, strict CSS import without Vite globals | [Consumer test](../sdk/vue/tests/consumer.mjs) |
| Bilingual playback in narrow and desktop windows | [Tour test](../sdk/vue/tests/tour.mjs) |

## 本机验收路径

桌面端完成登录和模型验证后，通过「偏好设置 → 返回离线示例」打开「协作演练 → 供应商延期」，模拟延期，在预览内确认两项受影响，取消后原任务版本不变。确认重做后应看到 70 → 94 件，库存运行和文件编号不变。验收后可再次演练，旧文件仍可查看。另一个案例在待答复时退出再打开，仍可选择归属项目。独立运行 `npm --prefix sdk/vue run test:soak` 可以实等 310 秒，验证原问题跨 JVM 恢复与验收状态。

在 Windows 上运行 `npm --prefix desktop run test:access`，验证隐藏窗口中的网页授权、取消、回调、身份隔离、密钥失效与更换、按模型目录恢复和草稿派发。授权方与模型提供商使用测试替身，令牌交换服务、回环端口、预加载桥接、模型验证和任务保存走真实代码。运行 `npm --prefix desktop test` 验证回调状态、PKCE、拒绝、过期、严格权限及换人后的授权范围。

可选的 `npm --prefix desktop run test:identity:live` 通过已登录的本机 GitHub CLI 核实当前身份，确认仍需配置服务商，然后退出。正式浏览器授权需要用户亲自确认 GitHub 权限。要验证独立的授权码回调，按[部署说明](../examples/github-oauth/README.md)注册自己的 OAuth 应用。

点击[交互回放](https://yqc1.github.io/JAgent/?case=travel&lang=zh)，先从一份凭证进入选择界面，答复后退回费用复核。检查行程核对仍为 v1，费用和汇总更新至 v2。回放使用合成数据，只有预先录制的路径。本机单文件应用则由 Java 根据用户操作即时执行任务和工具。

桌面录入模型密钥前请核对连接目标。Java 本机示例的模型替身、演示数据和离线规则与付费推理分开测试。常规验证不发送模型请求。可选的 DeepSeek 测试仅使用明确启用的专用配置。 Windows 便携开发版没有数字签名，尚未验证 macOS 或 Linux 桌面分发。参见[使用边界](../SECURITY.md)。
