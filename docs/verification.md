# Verification and release boundaries

The default checks use controlled inputs and local providers. [CI](https://github.com/yqc1/JAgent/actions/workflows/ci.yml) covers Java on Windows and Linux, the desktop build, Vue, the public site and independent consumers. Run the full Electron tests on Windows for native app behavior. Browser identity and model providers in the default tests use local test doubles.

## Desktop release checks

- `npm --prefix desktop test` includes [state transitions](../desktop/tests/crew-motion.test.ts), approval retention and long transcripts. `npm --prefix desktop run test:auto-team` checks actual canvas frames in Electron, system and manual motion controls, keyboard focus, handoff direction, and restoring reports without replay.
- `npm --prefix desktop run test:workspace` covers tool-based hiring, decline, a real temporary Git repository, approved writes and edits, Bash and roster migration. Have Git and Bash installed.
- `npm --prefix desktop run test:employees` adds voluntary hiring, automatic delegation, manual-only profiles, stopping and taking over, local business forms, stale previews and [private drafts](../desktop/tests/web-handoff.mjs).
- `npm --prefix desktop run test:access` includes [native permission decisions](../desktop/tests/session-access.mjs), sign-in, profile isolation, workspace tools and [in-chat delegation](../desktop/tests/auto-team.mjs). [Java checks](../jagent-server/src/test/java/dev/jagent/server/DesktopCollaborationTest.java) cover permission narrowing, changes to an employee during approval, declined operations and dependent tasks.
- `npm --prefix desktop run test:daily` covers user-selected files, skills, an independent Java MCP server and explicit approval in a temporary directory. The test data and service belong to the test harness.

### Optional paid checks

The two opt-in commands `npm --prefix desktop run test:workspace:deepseek` and `npm --prefix desktop run test:auto-team:deepseek` require `JAGENT_ALLOW_DEEPSEEK_TEST=1` and `DEEPSEEK_API_KEY` in the test process. They use temporary profiles. Keep credentials outside the repository. The first compares a question and an assignment using a temporary Git project. The second checks an ordinary greeting, parallel assignments and a dependent review. Provider decisions can vary. Passing local protocol tests alone does not verify a live model.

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

1. 登录后核对供应商、模型和自己的密钥。在新账号中确认只有主 Agent。用文件夹按钮选择测试用 Git 项目。
2. 让主 Agent 提议创建 Git 日报助理。先拒绝，再确认，核对名册只有已确认的一位员工。问概念问题，再要求整理实际提交，分别检查工具记录和提交编号。
3. 在「请求批准」下拒绝一次写入。确认文件没有修改，依赖该交付的任务被跳过。独立工作可继续。接手后检查草稿和一键恢复协作。
4. 在可信临时目录内检查权限弹窗。取消提权应保留原档位。确认完全访问后，新建会话、分支、重启各检查一次默认档位。原会话切换档位不改变运行中的授权。
5. 选择已配置的网页员工，检查本机交接、表单预览和单次确认。删除或重新配置网页员工后，原交接卡应失效。

浏览器授权需本人确认。端到端测试用独立配置验证回调、取消、身份隔离和密钥更换。真实授权码回调的配置见[部署说明](../examples/github-oauth/README.md)。Windows 便携包没有数字签名。参见[使用边界](../SECURITY.md)。
