# GitHub 身份与部署

JAgent Desktop 0.7.0 每次打开都先核对 GitHub 身份，再验证本人配置的模型，完成两步后开放工作台。内置演练、项目配置、启动参数和外部 Java 服务共用这一入口。网页版回放、Java 库、CLI 和 Vue SDK 不依赖桌面登录。业务系统继续负责自己的登录和授权。

## 直接使用本机 GitHub CLI

1. 先[安装 GitHub CLI](https://cli.github.com/)，在终端运行 [`gh auth login --hostname github.com`](https://cli.github.com/manual/gh_auth_login)。如果本机已经登录，直接在 JAgent 的[登录页](images/desktop-signin.png)点击「使用 GitHub CLI 登录」。安装 CLI 后若按钮还未出现，重启 JAgent。
2. 主进程从标准安装目录启动 [GitHub CLI](https://cli.github.com/manual/gh_api)，仅请求当前用户的 `id` 和 `login`。CLI 自行处理凭据。JAgent 不执行 `gh auth token`，不读取密码或复制 CLI 凭据。启动子进程时不传递 `GH_TOKEN`、`GITHUB_TOKEN` 等环境令牌。
3. 核对用户名，进入[模型设置](images/desktop-provider.png)。账号不对时点「切换账号」，在终端执行 `gh auth switch --hostname github.com` 选定账号，再登录。工作台内可以通过「偏好设置 → 退出登录」结束本次连接。GitHub CLI 的登录状态保持不变。

为避免工作区里的同名程序被执行，应用只在 Windows 的 Program Files 下的 GitHub CLI 目录和受支持的 Unix 安装目录中查找可执行文件。此功能需要访问 github.com。不会自动登录，也不会向 GitHub 发送工作区文件、模型密钥或对话。

## 连接自己的模型

- 选择 DeepSeek、OpenAI、Anthropic 或 OpenAI 兼容服务。官方预设固定请求地址。使用兼容服务时，先确认域名属于可信的服务商，再输入该服务的密钥。远程服务要求 HTTPS。
- 填写本人已有的 API Key，指定模型 ID，或通过「读取模型列表」选择。点击「验证并进入工作台」，本机 Java 只向选定模型发送一条简短测试消息 `Reply only with OK.`，不附带任务、工具或历史。服务商可能计费。请勿把密钥填写到其他字段。
- 默认勾选「下次登录后自动核对模型列表并进入」。下次本人登录后，只尝试读取已保存服务的模型目录。目录中有该模型时可直接进入。如果 Key 已失效、模型不可见或网关不支持目录，界面会留在配置页。可更新密钥，或手动验证模型。取消自动核对后，每次登录都由本人确认验证。
- 「模型与服务」里可以添加其他服务商，为每个模型配置自己的凭据，按角色分配模型。更换默认模型、流式选项或默认密钥并保存会重新验证。清空模型后立即返回配置页。登录前无法启动工作台或查看模型设置。

如果本机配置文件损坏、迁移后无法解密或密钥失效，验证失败后可点「重置此账号的模型设置」。确认后清除当前账号的模型、密钥和角色绑定，保留任务、会话及文件。只需更换密钥时，在密钥栏直接输入新值即可。

## 本机数据与升级

- Windows 默认在 `%APPDATA%\JAgent\profiles\github-<数字 ID>\` 内分别保存各账号的数据。显式设置 `JAGENT_DATA_DIR` 会改变根目录。模型密钥通过系统安全存储加密，绑定账号、模型配置编号、服务商和地址。模型 ID、会话、任务和文件可能包含明文，请保护系统账户。共享一台电脑的不同人员请使用独立系统账户。GitHub 登录不能防止同一系统用户读取本机文件或直接使用已登录的 CLI。
- 退出登录会关闭桌面托管的服务和订阅，清空界面草稿，保留加密设置及已保存的数据。外部服务仍由宿主管理。不会同步到 GitHub 或云端。
- 0.6.0 的旧数据保留在原目录。新账号首次登录需重新配置服务商，应用不会把旧密钥或历史自动分配给第一个登录的人。

## 为发行版启用独立设备授权

使用独立 [GitHub OAuth 应用](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)，在[应用注册页](https://github.com/settings/applications/new)由项目维护者完成注册并启用 **Enable Device Flow**。应用名称可使用 JAgent Desktop，主页填写实际发布的项目地址，回调字段使用维护者控制的 HTTPS 地址。设备授权使用 GitHub 验证页。

仅使用公开的 **Client ID**。不要配置客户端密钥、个人访问令牌或已有应用的内部凭据。启动时提供 `JAGENT_GITHUB_CLIENT_ID`，或在构建发行包时提供 `JAGENT_BUILD_GITHUB_CLIENT_ID`。安装包没有内置项目 ID 时，已登录的 GitHub CLI 通道仍可独立使用。

```powershell
$env:JAGENT_GITHUB_CLIENT_ID = '<public OAuth Client ID>'
.\JAgent.exe
```

在登录页选择「使用 GitHub 登录」，核对应用名称，在 GitHub 官方设备页面输入本机显示的验证码。退出应用或取消登录会停止等待。主进程按 GitHub 返回的时间间隔轮询，处理限流、拒绝和过期。设备流程使用[空权限范围](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)，仅调用一次 [GET /user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) 确认身份。设备凭证、访问令牌和刷新令牌均不传给界面，不写入磁盘。若需撤销已授予应用的权限，请在 [GitHub 授权管理](https://github.com/settings/applications) 操作。

## GitHub 能承载的部分

| 组件 | 部署方式 |
| --- | --- |
| 官网、双语回放、固定版本 Maven 文件 | [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) 托管静态内容 |
| 构建、回归和发布 | [GitHub Actions](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) 执行校验及部署流程，Releases 提供下载 |
| 桌面端 Java 服务 | 每台电脑本地运行，回环访问。工作区和设备凭据由本机管理 |
| 多用户、同步和审计 | 需要单独的应用服务器和存储。宿主验证登录、租户、单据和操作权限 |

服务器不能接受桌面端提交的账号名作为登录证明。接入业务系统时应使用宿主自己的登录会话。按已认证主体解析 [ReviewAccess](../jagent-spring-boot-starter/src/main/java/dev/jagent/spring/web/ReviewAccess.java)，按授权范围隔离工作区，并在提交前重新核对权限与版本。切勿将本机 Java 端口、模型配置或用户工作目录直接暴露到公网。

## English

Desktop requires GitHub sign-in on every launch. Install GitHub CLI, run `gh auth login --hostname github.com` and click **使用 GitHub CLI 登录**. Choose your provider and verify a model using your own API key. Verification sends one small, potentially billable model request. By default, subsequent sign-ins check the model catalog first. Sign out via **偏好设置 → 退出登录**. Your CLI stays signed in. Each numeric GitHub ID gets a separate local profile. Protect your operating system account and the local data directory. Existing 0.6.0 profiles stay separate. See the [English guide](en.md).

For the optional [device flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow), register a dedicated OAuth app and enable Device Flow. Supply the **public client ID** via `JAGENT_GITHUB_CLIENT_ID` at launch or `JAGENT_BUILD_GITHUB_CLIENT_ID` at build time. The app uses the access token once in the main process and discards it. This version has no shared account database, cloud sync or multi-user server.
