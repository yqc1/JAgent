# Verification and release boundaries

The standard checks run without a cloud model. [CI](https://github.com/yqc1/JAgent/actions/workflows/ci.yml) runs Java tests on Windows and Linux, then exercises the Vue SDK, the recorded tour, the desktop build and the runnable playground on Linux. The desktop Electron end-to-end suite is an additional local check.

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
java -cp dist/jagent-playground.jar examples/Quote.java
npm --prefix sdk/vue run test:playground
npm --prefix desktop ci --ignore-scripts
npm --prefix desktop run format:check
npm --prefix desktop test
npm --prefix desktop run build
```

To test the desktop windows, run `npm ci` with install scripts enabled inside `desktop`, run `npm run build` then `npm run test:e2e` on a graphical development machine. Use `npm run package:win` on Windows x64 to build and self-test a portable application. The [desktop guide](../desktop/README.md) describes optional model checks, including potential cost.

## What to look for

| Check | Evidence |
| --- | --- |
| Atomic team creation and stale grants | [TeamPlanTest](../jagent-server/src/test/java/dev/jagent/server/TeamPlanTest.java) |
| Diamond-shaped dependency graph, denied work and skill drift | [ReworkPlanTest](../jagent-team/src/test/java/dev/jagent/team/board/ReworkPlanTest.java) |
| Both project choices, all rerun roots, unchanged artifact ID and rejected stale review | [EvidenceReviewTest](../jagent-examples/src/test/java/dev/jagent/examples/EvidenceReviewTest.java) |
| Real UI, same-origin SSE and separate approval in a standalone JAR | [Playground check](../sdk/vue/tests/playground.mjs) |
| Floating assistant, host extension slots, user decision, draft mutation, touch and keyboard input | [Widget check](../sdk/vue/tests/widget.mjs) |
| Clean Vue installation, packaged declarations, strict CSS import without Vite globals | [Consumer test](../sdk/vue/tests/consumer.mjs) |
| Bilingual playback in narrow and desktop windows | [Tour test](../sdk/vue/tests/tour.mjs) |

## 本机验收路径

点击[交互回放](https://yqc1.github.io/JAgent/?lang=zh)，先从一份凭证进入选择界面，答复后退回费用复核。检查行程核对仍为 v1，费用和汇总更新至 v2。回放使用合成数据，只有预先录制的路径。本机单文件应用则由 Java 根据用户操作即时执行任务和工具。

桌面录入模型密钥前请核对连接目标。Java 本机示例的模型替身、演示数据和离线规则与付费推理分开测试。常规验证不发送模型请求。可选的 DeepSeek 测试仅使用明确启用的专用配置。 Windows 便携开发版没有数字签名，尚未验证 macOS 或 Linux 桌面分发。参见[使用边界](../SECURITY.md)。
