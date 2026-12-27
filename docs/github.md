# GitHub 登录与个人模型

JAgent Desktop 0.10.0 每次打开都先核对 GitHub 身份，再验证本人选择的模型。通过后才能使用本机工作台、离线示例或外部服务。网页回放、Java 库、命令行和 Vue SDK 可独立使用。

## 通过 GitHub 网页登录

1. 解压完整的 Windows 便携包，启动 `JAgent.exe`，点「[通过 GitHub 网页登录](images/desktop-signin.png)」。便携包随附 [GitHub CLI](https://github.com/cli/cli/releases/tag/v2.108.0) 与许可证，无需打开终端或另装 CLI。
2. 核对权限。默认发行版通过 [GitHub CLI](https://cli.github.com/manual/gh_auth_login) 发起浏览器设备授权，应用名为 **GitHub CLI**。它申请 `repo`、`read:org` 和 `gist`，包括仓库读写、读取组织和管理 Gist。授权范围大于读取身份所需，会在本机保存 CLI 登录并切换其当前账号。确认愿意授予这些权限后再继续。
3. 点「获取网页授权码」。选「复制并打开 GitHub」会将一次性验证码写入剪贴板并打开系统浏览器。想保留剪贴板内容就选「只打开验证页」，手动输入。只在 [github.com/login/device](https://github.com/login/device) 输入自己发起的验证码，不发给任何人。
4. 在 GitHub 核对账号和应用名称，确认授权。桌面端会自动进入下一步。在[连接模型](images/desktop-provider.png)时核对显示的用户名。已登录过的用户可直接点「使用 GitHub CLI 登录」，跳过获取验证码。

「取消登录」会停止等待。验证码失效时，回到登录页重新获取。授权已在 GitHub 完成时，取消本次桌面登录不会撤销已有授权。更换账号时用「切换账号」，或在工作台选择「偏好设置 → 退出登录」。也可先运行 `gh auth switch --hostname github.com` 切换 CLI 账号。撤销应用授权请前往 [GitHub 应用设置](https://github.com/settings/applications)，留意对其他使用该 CLI 的程序的影响。

桌面进程核对内置程序的 SHA-256，备用路径限于标准安装目录。不会在工作区查找同名程序。开发模式可[安装 GitHub CLI](https://cli.github.com/) 后重启。CLI 自行管理访问令牌，系统凭据存储不可用时可能回退到本地配置文件。JAgent 使用固定的 [`gh api user`](https://cli.github.com/manual/gh_api) 查询，仅接收数字 ID 和公开用户名，不调用 `gh auth token`。不将模型密钥或工作区内容发给 GitHub。

## 连接自己的模型

- 选择 DeepSeek、OpenAI、Anthropic 或 OpenAI 兼容服务。官方预设固定请求地址。使用兼容服务时，先确认域名属于可信的服务商，再输入该服务的密钥。远程服务要求 HTTPS。
- 填写本人已有的 API Key，指定模型 ID，或通过「读取模型列表」选择。点击「验证并进入工作台」，本机 Java 只向选定模型发送一条简短测试消息 `Reply only with OK.`，不附带任务、工具或历史。服务商可能计费。请勿把密钥填写到其他字段。
- 默认勾选「下次登录后自动核对模型列表并进入」。下次本人登录后，只尝试读取已保存服务的模型目录。目录中有该模型时可直接进入。如果 Key 已失效、模型不可见或网关不支持目录，界面会留在配置页。可更新密钥，或手动验证模型。取消自动核对后，点「核对列表并进入工作台」才会发起目录查询。目录不可用时仍可明确选择一次可能计费的简短请求。
- 「模型与服务」里可以添加其他服务商，为每个模型配置自己的凭据，按角色分配模型。更换默认模型、流式选项或默认密钥并保存会重新验证。在设置中手动测试成功后，2 分钟内原样保存同一默认模型与密钥，复用验证一次。清空模型后立即返回配置页。登录前无法启动工作台或查看模型设置。

如果本机配置文件损坏、迁移后无法解密或密钥失效，验证失败后可点「重置此账号的模型设置」。确认后清除当前账号的模型、密钥和角色绑定，保留任务、会话及文件。只需更换密钥时，在密钥栏直接输入新值即可。

## 本机数据与升级

- Windows 默认在 `%APPDATA%\JAgent\profiles\github-<数字 ID>\` 内分别保存各账号的数据。显式设置 `JAGENT_DATA_DIR` 会改变根目录。模型密钥通过系统安全存储加密，绑定账号、模型配置编号、服务商和地址。模型 ID、会话、任务和文件可能包含明文，请保护系统账户。共享一台电脑的不同人员请使用独立系统账户。GitHub 登录不能防止同一系统用户读取本机文件或直接使用已登录的 CLI。
- 退出登录会关闭桌面托管的服务和订阅，清空界面草稿，保留加密设置及已保存的数据。外部服务仍由宿主管理。不会同步到 GitHub 或云端。
- 0.6.0 的旧数据保留在原目录。新账号首次登录需重新配置服务商，应用不会把旧密钥或历史自动分配给第一个登录的人。

- 从 0.7.0 升级时，同一个 GitHub 数字 ID 继续使用原有账号目录。等待前置任务的分工可能在重进时暂停。查看进度后再恢复。

## 使用自己的 OAuth 应用

独立发行版可选择项目自己的 [GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)。两种模式均请求[空权限范围](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)，主进程使用令牌调用 [GET /user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user)，不把令牌交给页面或存入模型配置。

| 应用配置 | 用户体验 |
| --- | --- |
| 只提供 `JAGENT_GITHUB_CLIENT_ID`，注册时启用 Device Flow | 在 GitHub 官方页面输入本机显示的验证码，核对应用名称后授权。无需独立服务器 |
| 同时提供 `JAGENT_GITHUB_EXCHANGE_URL` | 通过系统浏览器授权，本机短时回环端口自动接收回调，无需粘贴设备码。需要维护者部署[令牌交换服务](../examples/github-oauth/README.md) |
| 两者均不配置 | Windows 便携包使用 GitHub CLI 的浏览器设备授权，也可复用本机 CLI 登录 |

授权码模式使用随机 `state`、PKCE S256 和临时 `127.0.0.1` 端口，5 分钟内有效。桌面端只需要公开 Client ID 和服务地址，客户端密钥只保留在交换服务。未配置独立应用时不使用其他项目的 Client ID。

## GitHub 能承载的部分

| 组件 | 部署方式 |
| --- | --- |
| 官网、双语回放、固定版本 Maven 文件 | [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) 托管静态内容 |
| 构建、回归和发布 | [GitHub Actions](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) 执行校验及部署流程，Releases 提供下载 |
| 桌面端 Java 服务 | 每台电脑本地运行，回环访问。工作区和设备凭据由本机管理 |
| 独立 OAuth 应用的授权码交换 | 单独的 HTTPS 服务，见[部署示例](../examples/github-oauth/README.md) |
| 多用户、同步和审计 | 需要单独的应用服务器和存储。宿主验证登录、租户、单据和操作权限 |

服务器不能接受桌面端提交的账号名作为登录证明。接入业务系统时应使用宿主自己的登录会话。按已认证主体解析 [ReviewAccess](../jagent-spring-boot-starter/src/main/java/dev/jagent/spring/web/ReviewAccess.java)，按授权范围隔离工作区，并在提交前重新核对权限与版本。切勿将本机 Java 端口、模型配置或用户工作目录直接暴露到公网。

## English

The Windows package includes the [official GitHub CLI](https://cli.github.com/manual/gh_auth_login). Click **通过 GitHub 网页登录**, review the permissions, request a code and enter it only on [GitHub’s device page](https://github.com/login/device). **复制并打开 GitHub** replaces the clipboard with the code. **只打开验证页** opens the page without copying. The CLI requests **repo, read:org and gist**. This exceeds the needs of identity verification and updates the active CLI login. The CLI manages its own credentials and may fall back to a local file if secure storage is unavailable. **使用 GitHub CLI 登录** reuses an existing login.

Desktop reads the numeric user ID and login. Each ID has a separate local profile. Verify your own provider key before entering. The first test sends a short, potentially billable request. Later sign-ins can check the model catalog. Signing out of JAgent leaves the CLI login and encrypted provider settings on the device. Protect the operating system account and data directory.

Distributors can use [a dedicated OAuth app](../examples/github-oauth/README.md) with empty scopes, either in device mode or with a PKCE loopback callback and a separate token exchange service. Neither the client secret nor a user's provider key belongs in a desktop build. [Desktop guide](en.md)
