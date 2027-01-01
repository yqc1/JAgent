# JAgent Vue 3 水滴助手体验包

## 直接体验

解压完整目录。在 Windows 上双击 `start-demo.cmd`，也可在当前目录执行 `node scripts/demo.mjs`。按终端显示的 `http://127.0.0.1:随机端口` 打开浏览器，使用结束按 Ctrl+C。无需安装 npm 依赖、启动桌面端或填写模型密钥。

启动时会自动跳过浏览器限制的端口。如果已手动设置 `JAGENT_DEMO_PORT`，遇到端口不可用时可以在当前 PowerShell 窗口执行 `$env:JAGENT_DEMO_PORT = "0"`，再运行 `node scripts/demo.mjs` 重新分配。

示例依赖 Node.js 22.12+ 或 24 和 Java 21。Windows 启动器会在默认 JAVA_HOME 版本过低时查找已安装的 JAgent 0.12.0、0.10.0、0.9.0、0.8.1、0.8.0、0.6.0、0.5.1、0.5.0、0.2.0 或 0.1.4 运行时与用户目录下的 .jdks/21。可在当前终端临时设置 JAVA_HOME。启动过程保留系统环境变量。

1. 在「单据复核」选择成都 BX-1043，点右下角水滴，再点「核对单据」。切换项目，点「填入单据」，可以在原表单核对结果。点「撤销填写」还原草稿。
2. 点「组队复核」，查看三名角色的分工，再点「开始协作」。阅读出差申请和培训通知，确认项目后点「答复并继续」。
3. 点「退回一项」查看受影响的交付，选择「只重做 2 项」。验收后把项目填入草稿，或从右上角打开同一份完整任务板。
4. 返回成都单据，先留空项目尝试提交。补选项目并提交，核对预览后允许本次操作，检查回执和可用单据状态。
5. 打开「采购申请」，填写 PO-652、机械键盘、3、149.99。审批显示含税合计 ¥449.97。重复提交相同申请不会生成第二笔。

全部记录均为虚构。工作流由 Java 规则执行，不调用模型。关闭服务后清空。演示网关限本机单人使用。

## 安装到自己的项目

- 将 `jagent-vue-0.12.0.tgz` 复制到已有 Vue 3.5 项目，执行 `npm install ./jagent-vue-0.12.0.tgz`。
- [悬浮机器人示例](../example/TravelAssistant.vue) 可以单独参考。业务系统使用 `JAgentWidget` 或 `mountJAgentWidget` 挂载，操作面板由宿主通过插槽提供。
- 阅读 [SDK 接入手册](../README.md)，从 [页面示例](../example/App.vue) 复制所需组件和插槽。`example/main.ts` 是应用入口。
- [PurchaseRequests.java](../../../jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java) 展示注解生成面板、金额试算和重复提交保护。[TravelDesk.java](../../../jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java) 展示 Java 注册面板、执行规则、风险审批、交付与通信。`scripts/demo.mjs` 提供仅供本机演示的同源转发。
- 要修改体验项目，先执行 `npm install`，修改后执行 `npm run build`，再用 `npm run demo` 启动。原始构建产物在 `demo-dist`，Java 服务在 `lib`。

生产接入需由业务网关验证用户、租户与资源权限。模型密钥和 Java 服务令牌始终留在后端。
