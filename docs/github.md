# GitHub 身份与部署

JAgent Desktop 默认在本地运行。无需登录就能使用工作台、配置模型和运行离线演练。身份连接只显示本次桌面会话中的 GitHub 账号名与数字编号。它不会授予文件、MCP、团队或业务数据的访问权限。

## 直接使用本机 GitHub CLI

1. 如果已经在这台机器登录 GitHub CLI，打开「偏好设置 → GitHub 身份」，选择「连接 GitHub CLI 账号」。如果本机尚未登录，在终端用 `gh auth login` 登录 github.com。
2. 主进程从标准安装目录启动 [GitHub CLI](https://cli.github.com/manual/gh_api)，仅请求当前用户的 `id` 和 `login`。CLI 自行处理凭据。JAgent 不执行 `gh auth token`，不读取密码或复制 CLI 凭据。启动子进程时不传递 `GH_TOKEN`、`GITHUB_TOKEN` 等环境令牌。
3. 确认账号后，侧栏显示当前身份。点击「断开连接」或退出应用可清除本次连接。GitHub CLI 的登录状态不变。

为避免工作区里的同名程序被执行，应用只在 Windows 的 Program Files 下的 GitHub CLI 目录和受支持的 Unix 安装目录中查找可执行文件。此功能需要访问 github.com。不会自动登录，也不会向 GitHub 发送工作区文件、模型密钥或对话。

## 为发行版启用独立设备授权

使用独立 [GitHub OAuth 应用](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)，在[应用注册页](https://github.com/settings/applications/new)由项目维护者完成注册并启用 **Enable Device Flow**。应用名称可使用 JAgent Desktop，主页填写实际发布的项目地址，回调字段使用维护者控制的 HTTPS 地址。设备授权使用 GitHub 验证页。

仅使用公开的 **Client ID**。不要配置客户端密钥、个人访问令牌或已有应用的内部凭据。启动时提供 `JAGENT_GITHUB_CLIENT_ID`，或在构建发行包时提供 `JAGENT_BUILD_GITHUB_CLIENT_ID`。安装包没有内置项目 ID 时，已登录的 GitHub CLI 通道仍可独立使用。

```powershell
$env:JAGENT_GITHUB_CLIENT_ID = '<public OAuth Client ID>'
.\JAgent.exe
```

在「偏好设置」选择「使用 GitHub 登录」，核对应用名称，在 GitHub 官方设备页面输入本机显示的验证码。关闭设置或取消登录会停止等待。主进程按 GitHub 返回的时间间隔轮询，处理限流、拒绝和过期。设备流程使用[空权限范围](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)，仅调用一次 [GET /user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) 确认身份。设备凭证、访问令牌和刷新令牌均不传给界面，不写入磁盘。若需撤销已授予应用的权限，请在 [GitHub 授权管理](https://github.com/settings/applications) 操作。

## GitHub 能承载的部分

| 组件 | 部署方式 |
| --- | --- |
| 官网、双语回放、固定版本 Maven 文件 | [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) 托管静态内容 |
| 构建、回归和发布 | [GitHub Actions](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) 执行校验及部署流程，Releases 提供下载 |
| 桌面端 Java 服务 | 每台电脑本地运行，回环访问。工作区和设备凭据由本机管理 |
| 多用户、同步和审计 | 需要单独的应用服务器和存储。宿主验证登录、租户、单据和操作权限 |

服务器不能接受桌面端提交的账号名作为登录证明。接入业务系统时应使用宿主自己的登录会话。按已认证主体解析 [ReviewAccess](../jagent-spring-boot-starter/src/main/java/dev/jagent/spring/web/ReviewAccess.java)，按授权范围隔离工作区，并在提交前重新核对权限与版本。切勿将本机 Java 端口、模型配置或用户工作目录直接暴露到公网。

## English

In **偏好设置** (Preferences), use **连接 GitHub CLI 账号** to display the account already signed into GitHub CLI on this computer. Only the numeric ID and login are shown. Disconnecting clears the session label and leaves the CLI signed in. The local agent service has separate authorization.

For the optional [device flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow), register a dedicated OAuth app and enable Device Flow. Supply the **public client ID** via `JAGENT_GITHUB_CLIENT_ID` at launch or `JAGENT_BUILD_GITHUB_CLIENT_ID` at build time. The app uses the access token once in the main process and discards it. This version has no shared account database, cloud sync or multi-user server.
