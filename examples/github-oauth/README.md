# 自有 GitHub OAuth 应用与桌面回调

适合维护自己的桌面发行版。直接使用 Windows 便携包可以通过内置 GitHub CLI 登录，见[账号说明](../../docs/github.md)。仅需要空权限设备授权时，为自己的 OAuth App 开启 **Enable Device Flow**，仅提供公开的 `JAGENT_GITHUB_CLIENT_ID` 即可。

## 浏览器确认后自动返回

1. 在 [GitHub 注册 OAuth App](https://github.com/settings/applications/new)。主页填写自己控制的网站。把 **Authorization callback URL** 设为 `http://127.0.0.1/oauth/github/callback`。桌面端使用 [GitHub 支持的回环地址和动态端口](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)。如需同时保留设备验证码入口，请开启 Device Flow。
2. 准备独立的 Node.js 22.12 或更高版本服务。把应用的公开 Client ID 作为 `JAGENT_GITHUB_CLIENT_ID` 提供给服务进程。通过服务端密钥管理注入 `JAGENT_OAUTH_SECRET`。禁止将密钥写在源码、桌面环境、打包参数、网页或命令行历史里。
3. 在仓库根目录运行 `node examples/github-oauth/server.mjs`。进程仅监听 `127.0.0.1`，默认端口为 `8897`，可用 `PORT` 覆盖。用 TLS 反向代理仅开放 `POST /github/oauth/exchange`，按来源限流，限制请求大小，禁用请求体和响应体日志、缓存与跨域访问。GitHub Pages 可托管静态介绍页，交换服务需独立部署。
4. 在桌面启动进程提供下面两个公开配置，将示例值替换为真实的公开信息。

```powershell
$env:JAGENT_GITHUB_CLIENT_ID = '<public OAuth Client ID>'
$env:JAGENT_GITHUB_EXCHANGE_URL = 'https://accounts.example.com/github/oauth/exchange'
.\JAgent.exe
```

发行版打包时可改用 `JAGENT_BUILD_GITHUB_CLIENT_ID` 和 `JAGENT_BUILD_GITHUB_EXCHANGE_URL`。构建地址必须是 HTTPS。运行时可对本机联调使用 `http://127.0.0.1:8897/github/oauth/exchange`。如果启动时覆盖内置 Client ID，请同时提供与之匹配的交换服务地址。

## 验证流程

点击「通过 GitHub 网页登录」。桌面端在本机创建一次性回调，浏览器打开 GitHub 的授权页，携带随机 `state` 和 S256 PKCE challenge。确认授权后，浏览器显示结果，用户回到 JAgent 继续验证模型。取消和超时会关闭监听。授权过程中请勿分享完整浏览器地址。

交换服务接收固定的 Client ID、一次性授权码、PKCE verifier 以及精确的本机回调地址，向 GitHub 换取空权限令牌。仅桌面主进程接收令牌并查询 GitHub 当前用户，界面只接收公开身份。模型密钥和工作区数据不经过此服务。不要把这个示例用作业务 API 的会话或权限系统。

`npm --prefix desktop test` 会启动回环监听和实际的交换服务，以模拟 GitHub 响应检查状态、权限、非法回调、重复请求、取消和拒绝路径。正式上线前，用自己登记的应用确认浏览器显示的名称、域名、授权范围与回调结果。

## English

Register your own [GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) with callback URL `http://127.0.0.1/oauth/github/callback`. Run `node examples/github-oauth/server.mjs` with Node 22.12+, a public `JAGENT_GITHUB_CLIENT_ID` and **server-only** `JAGENT_OAUTH_SECRET`. The service listens on `127.0.0.1:8897` by default. Publish only the exact POST endpoint behind TLS with rate limits and no body logging or caching. Configure the desktop with the public Client ID and `JAGENT_GITHUB_EXCHANGE_URL` as above. The client generates a short-lived loopback callback, state and a PKCE verifier. A dedicated app with Device Flow enabled can instead use only the public Client ID.
