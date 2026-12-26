# Spring Boot integration

One component can supply a typed tool and a form that use the same business method. Try [the runnable test](../jagent-spring-boot-starter/src/test/java/dev/jagent/spring/SpringTest.java) without a remote model. The starter is built here with JDK 21 and Spring Boot 3.5.

## 1. Install from source

From the root of a checkout of this version, install the starter and the modules it needs in your local Maven repository. The package is not published to Maven Central.

```sh
./mvnw -pl jagent-spring-boot-starter -am install
```

Add this dependency to an existing Spring Boot application.

```xml
<dependency>
  <groupId>dev.jagent</groupId>
  <artifactId>jagent-spring-boot-starter</artifactId>
  <version>0.5.1</version>
</dependency>
```

## 2. Register a component

Put the component under your application's component scan. Name each parameter explicitly if your build does not retain parameter names.

```java
import dev.jagent.business.AgentAction;
import dev.jagent.business.annotation.Field;
import dev.jagent.core.Tool;
import dev.jagent.spring.AgentTools;

@AgentTools
public class Stock {
    @AgentAction(name = "Stock lookup", risk = Tool.Risk.READ, approval = false)
    public String lookup(@Field(id = "code", value = "Item code") String code) {
        return "stock " + code;
    }
}
```

Inject `dev.jagent.business.Catalog` into your application service. The catalog is available even without a model bean.

```java
String answer = catalog.panel("lookup")
        .prepare("lookup", java.util.Map.of("code", "SO2"))
        .start(dev.jagent.core.RunOptions.defaults())
        .await().requireText();
// stock SO2
```

## 3. Decide what to expose

The [auto-configuration](../jagent-spring-boot-starter/src/main/java/dev/jagent/spring/JAgentAutoConfiguration.java) also creates a default `Agent` when a `Model` bean is available and there is no custom agent. Use `tool = false` to keep a method off the agent and `panel = false` for a tool-only method. Provide a role-specific agent to narrow permissions further. Existing custom catalogs remain under the host's control.

Registering a bean does not expose an HTTP endpoint. Applications can call the catalog in-process. To embed a browser client, the host must supply an authenticated gateway to the [Java API](api.md). Keep provider credentials server-side. For changes, review the [write example](../jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java) and protect the commit with authorization, idempotency and a transaction.

## 中文说明

先从源码将 starter 和所需模块安装到本机 Maven 仓库。已有 Spring Boot 应用引入依赖后，把 `@AgentTools` 放在组件扫描路径中，给公开方法加 `@AgentAction`，为参数设置稳定的 `@Field(id=...)`。不接模型也能注入 Catalog 运行结构化表单。注册组件不会自动公开 HTTP 路由。接入 Vue 前应在宿主网关校验用户、租户、单据和操作权限。
