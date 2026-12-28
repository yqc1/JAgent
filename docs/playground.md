# Run JAgent without a provider account

[Download the playground](https://github.com/yqc1/JAgent/releases/latest/download/jagent-playground.jar) and its [SHA-256 checksum](https://github.com/yqc1/JAgent/releases/latest/download/jagent-playground.jar.sha256). The JAR contains a synthetic Java business service, a Vue application, a loopback gateway and third-party licenses. Java 21 is the only runtime prerequisite.

```sh
java -jar jagent-playground.jar --proof
java -jar jagent-playground.jar
```

The first command runs a complete review, checks the retained file and run identifiers, verifies the new artifact versions, and exits. Add `--json` to print the measured counts and decisions as JSON. The second prints a loopback URL. Use `--port 7080` for an explicit port. Open the URL on the same machine, then follow these steps.

| In the local UI | What changes |
| --- | --- |
| Select 成都, BX-1043, and click the blue droplet | The assistant is scoped to the selected claim |
| 组队复核 → 开始协作 | Preview the three roles, then launch the Java workers |
| 出差申请 or 培训通知 → 选用此项目 → 答复并继续 | Read the conflicting source and answer one question |
| 退回一项 → 只重做 2 项 | Run the expense check and the downstream summary again. The sibling keeps its output |
| 采纳并填入草稿 | The host applies one project field to the draft. It has not submitted the claim |
| 收起助手 → 提交复核 → 允许本次 | After a separate approval the synthetic claim changes to submitted |

Stop the demo with Ctrl+C. By default, data is held in process memory. Use a private local directory to keep the example boards and simulated receipts between launches. Only one process may own this directory. Open the new URL after restarting.

```sh
java -jar jagent-playground.jar --stock-proof
java -jar jagent-playground.jar --state-dir .jagent-state
```

The stock proof returns the original and new recommendation, the retained inventory task and two rerun tasks. Try [the supplier replay](https://yqc1.github.io/JAgent/?case=stock&lang=en) or [the travel replay](https://yqc1.github.io/JAgent/?case=travel&lang=en). Do not expose the demonstration gateway to a network or put real customer data into it.

## Build the JAR and website

Run from the repository root using JDK 21 and Node.js 24. Replace `./mvnw` with `.\mvnw.cmd` on Windows.

```sh
./mvnw -B -ntp clean verify
npm --prefix sdk/vue ci --ignore-scripts
npm --prefix sdk/vue run build:demo
java scripts/AssemblePlayground.java
java -jar dist/jagent-playground.jar --proof
java -cp dist/jagent-playground.jar examples/Quote.java
npm --prefix sdk/vue run test:playground
npm --prefix sdk/vue run build:tour
npm --prefix sdk/vue run test:tour
```

The browser tests use an installed Chromium browser. Set `CHROME_PATH` to the executable if necessary. The [tour builder](../sdk/vue/scripts/record-tour.mjs) starts a new offline process for its dataset. It captures eight travel paths and a ninth supplier-delay scenario. The public site replays these finite paths in memory and sends no input to our servers. The [JAR](../jagent-examples/src/main/java/dev/jagent/examples/Playground.java) runs live Java workers. Both render the same [Vue component](../sdk/vue/src/JAgentTeamReview.vue).

## 中文快速体验

下载单个 JAR，使用 Java 21。加 `--proof` 可以在终端直接看到执行次数和保留的交付。普通启动会打印本机地址，按上表点击即可体验。此独立 JAR 使用合成数据，默认保存在内存。指定独立的 `--state-dir .jagent-state` 后，可在重启后继续预派发问题并查看历史验收。用 `--stock-proof` 查看 70 件到 94 件的调整结果。生产系统请使用自己的认证网关、权限和业务事务。
