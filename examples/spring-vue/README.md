# JAgent · Receiving desk

[中文](#中文) · Java 21 · Spring Boot 3.5 · Vue 3.5

Two records give different unloading docks for the same shipment. Resolve the conflict, rerun the warehouse check, then fill and undo a field in the host form. No model account is needed.

## Run

Use JDK 21, Node.js 24 and either Maven or the Maven wrapper. The GitHub release ZIP contains the wrapper, local JAgent Maven artifacts and the Vue tarball. Third-party dependencies still download from the normal registries. The source example uses the project's GitHub Pages Maven repository and GitHub Release tarball.

From this folder in the extracted starter run

```sh
npm --prefix web install --ignore-scripts
npm --prefix web run build
sh mvnw -B -ntp package
java -jar target/delivery-review-1.0.0.jar
```

In PowerShell use `.\mvnw.cmd -B -ntp package` for the third command. In a source checkout use `../../mvnw` or a system `mvn`.

Open [the local receiving desk](http://127.0.0.1:8079/). Select **Start team**, read the **Notice**, resolve it with **Dock C**, then **Rework → Rerun 2 tasks → Use in draft**. Try changing the dropdown manually before undo. The host rejects a stale edit. A fresh private window gives you a separate review.

## Adapt

- [DeliveryApp.java](src/main/java/example/DeliveryApp.java) registers the sources, revision checks, owner decision and field proposal. Replace the demonstration inputs with authorized records. Check that a source read matches its requested version.
- [App.vue](web/src/App.vue) hosts the editable field, identity check and explicit fill/undo callbacks. Supply a different client for another gateway and recreate the component when the account changes.
- The controller is explicitly imported. It only exposes the review endpoints. It has no business submission API. The sample isolates synthetic data by browser session on loopback. Closing or expiring the server session drops its in-memory review. This is not a login mechanism.
- Before deployment, resolve a stable authorized workspace on each request through `ReviewAccess`. Authorize the tenant, user and permitted records on the server. Keep the host's authentication and CSRF protection. Use one private directory per authorization scope for durable storage, with only one writer. Discard that workspace on revocation. Never use an untrusted request value as a storage path.

## 中文

这里有两张不同的装卸口凭证。先点 **Start team**，查看仓库通知并选择 Dock C。退回收货核查后，比较新旧交付，再把结论填入草稿。试着手工改动下拉框，再点撤销，已经修改的字段会保留下来。

解压发布包，在解压目录执行上方命令。Windows 第三条改为 `.\mvnw.cmd -B -ntp package`。浏览器访问 [本机示例](http://127.0.0.1:8079/)。示例按浏览器会话隔离合成数据，不执行下单。接入真实业务时，登录、租户隔离、单据授权、CSRF 防护和真实提交都由宿主负责。
