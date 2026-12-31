# Changelog

## Unreleased

- Index approved files, records and Git branches locally. Review changed evidence before updating a Wiki or sharing its summary with an assistant.
- Link business objects to source passages, compare rules against real records and preserve approved cases across revisions.
- Embed knowledge review and citations in Vue 3 applications with a Java endpoint scoped to one review.

### Desktop 0.12.1 preview

- Follow each assistant in the conversation. Light and dark views show independent work, approval waits and the return of completed results. Select a person for details or open the side panel and press Esc to return.
- Pause motion without stopping a task. The desktop follows the system's reduced-motion setting by default and stops drawing links outside the viewport.
- Keep pending approvals visible through bursts of other workers’ events. Preserve the right report and keyboard focus in long conversations.
- Public downloads still point to 0.12.0. The new features are available from source.

## 0.12.0

- Start with one main agent. Create assistants in chat with approval or through **我的员工**. The personal desktop starts empty. Old trigger phrases no longer dispatch work.
- Let the main agent choose assistants based on the conversation and enabled responsibilities. Follow up to four assignments in chat or a side panel. Take over, stop, or review completed reports without rerunning them.
- Choose read-only, ask first, workspace edits or full access next to **+**. Elevation requires native confirmation and only covers the current chat and its assigned assistants. New chats, forks and restarts start with approval requests. Terminal commands may affect files outside the selected directory and use the network.
- Employee creation, MCP calls and web form filling retain separate approval. A rejected assignment skips downstream work. Unrelated branches can finish. A disabled or changed profile cannot use a pending approval.
- Keep web handoffs on this device. The model can suggest an opted-in web assistant using a short description. Website fields, login state and credentials stay out of that description. Reconfiguring the assistant invalidates prior handoffs.
- See [Windows setup](docs/en.md), [chat permissions](docs/local-tasks.md), [delegation](docs/auto-team.md) and [release checks](docs/verification.md).

## 0.11.0

- Tell the main agent about a job and review its `create_employee` proposal in chat. A confirmed profile is saved to your account on this computer. Ask who is available with `list_employees`. A daily report is started by a message. Creating an employee does not schedule unattended work.
- Start in a personal folder or click the folder in the composer to choose a trusted project. The main agent and assigned local employees can inspect their environment, list, search and read files, and check local Git history. Try the [Git report walkthrough](docs/local-tasks.md#english).
- Review each file change or shell command before execution. Bash and PowerShell run with the current OS account's privileges and can reach beyond the project. Turn off terminal access independently or use read-only mode.
- Keep one local employee roster across projects, with separate conversation history and drafts. Review legacy keyword conflicts during import. The original records stay on this device.
- Java hosts can opt into shared workspace tools per role. Custom configurations and existing SDK callers keep their previous access. Customer demos and website recipes stay separate from personal files.

## 0.10.0

- New personal workspaces start with one main agent. Create named assistants, review local suggestions, match keywords or use an explicit mention. Stop work, take over a draft and return to an in-flight conversation.
- The Java planner now works only with the approved roster. Independent branches run concurrently and downstream workers receive declared reports. The server checks dependencies and shared budgets. **Migration** — `autoTeam: true` alone and `new AutoTeam(main)` no longer create anonymous analysts. [Pass an approved list](docs/auto-team.md).
- Desktop web assistants can summarize a table, fill empty fields or transfer a single row between websites. Includes synthetic practice pages, target record checks and single-use confirmation. Sites may save on input. [Scope](docs/employees.md#english).
- Updated desktop and Vue menus, preserved long numeric identifiers in approval previews and improved draft recovery. Optional customer and local training roles are separated from regular chat.
- Added a bilingual [interactive transfer demo](https://yqc1.github.io/JAgent/?lang=en#try), refreshed the desktop walkthrough and preserved the 0.9.0 Maven feed.

## 0.9.0

- Personal and local chats start with the main agent. A single model turn can answer directly or request 2–4 tool-free analyses with explicit dependencies. The main agent receives their reports and synthesizes the response.
- The desktop shows live progress, cancellation and expandable saved reports. Ctrl+N opens a conversation in personal workspaces. Boards remain available for explicit roles, approvals and handoffs.
- The Java `AutoTeam` worker shares the current model, cancellation and run limits. API integrations must enable `autoTeam` both on the role and on the request. Existing callers keep their original behavior.
- The Vue 3 client contracts support the optional request flag. The Spring Boot starter, repository archive and Vue package use the same version.

## Desktop 0.8.1

- Personal chat and local tasks go directly to the main agent (`assistant`). Restored drafts cannot route a new message to a sample team or a specialist. Configured workspaces still offer their own agents and teams.
- The new composer grows with your draft. Pick a model independently, or preview a team plan before handing off work. The customer support panel is now marked as a built-in example.
- GitHub sign-in and provider setup share a centered two-column layout. Dropdown menus support both themes, keyboard selection, cancellation and long model names.
- Existing profiles and model bindings carry over. Java and the Vue SDK remain at 0.6.0.

## Desktop 0.8.0

- Sign in from a browser using the bundled GitHub CLI after reviewing its permissions. Existing CLI accounts remain available. Distributors can configure a dedicated OAuth app with empty scopes, a loopback PKCE callback and a separate exchange service.
- Try a meeting note or customer handoff, or turn a chat draft into a team plan. Review the agent, model, prompt, tools and skills for each task. Reassignment drops capabilities unavailable to the new agent.
- See incomplete prerequisites before accepting a task and when resuming a saved plan. Closing the preview keeps your draft. Local planning and saving a plan do not call a model.
- Reuse one successful manual connection test for an identical save within two minutes. Returning users can explicitly check a saved model catalog without another chat completion. The key field stays disabled until a compatible endpoint is valid.
- Model HTTP failures include a localized next step and the status code. A regression test rejects the final request, retries the failed task and verifies both upstream deliveries keep their versions and run IDs.
- The Windows portable package includes the unmodified GitHub CLI v2.108.0 binary and license. Java and Vue SDK artifacts remain at 0.6.0.

## Desktop 0.7.0

- Sign in to GitHub at launch and verify your own provider key before opening the local workspace. The standard distribution uses GitHub CLI. Maintainers can enable a dedicated OAuth device flow.
- Choose DeepSeek, OpenAI, Anthropic or an OpenAI-compatible service. First-time verification sends a short, potentially billable request. Returning users can check the model catalog instead.
- Separate workspaces by GitHub ID. Bind encrypted credentials to the account and destination. Signing out clears pending drafts and releases desktop-managed connections.
- Existing 0.6.0 data stays in place. Enter your key again on first sign-in. Desktop now requires a keyed default even for access to the bundled exercises. Java components, Vue SDK and the browser replay keep their existing integration and authentication behavior.

## 0.6.0

- The portable Windows ZIP uses UTF-8 filenames for all three Chinese practice files. Its contents match the original 0.6.0 installation. The original download remains available.
- JAgent Desktop adds two offline team exercises, source drill-down, typed owner decisions, impact previews, comparison of delivery versions and replay with the previous files preserved.
- The runtime separates human wait time from execution budgets and saves pre-dispatch questions with a revision check. Bound reviews reopen the same board within a single authorization scope.
- Read and draft tasks can opt in to branch reruns. The Java service validates the full affected set, current deliveries, skill versions and changed sources before dispatch.
- Connect the current GitHub CLI profile for a single desktop session. A dedicated OAuth client ID enables optional device authorization. There is no shared cloud workspace.
- The Vue assistant supports guarded multi-field drafts, undo, refresh recovery and an AG-UI text adapter. A standalone Spring + Vue project, explicit MVC review adapter and fixed-version Maven feed are available.
- The website now opens on the desktop workbench. Recorded browser examples remain available with `?case=travel` and `?case=stock`.

## 0.5.1

- Ship the stylesheet declaration in the Vue tarball. The clean consumer now type-checks CSS imports without Vite globals, with `noUncheckedSideEffectImports` enabled.
- Bind the team review projection to both panel ID and record ID. Upgrade the host and SDK together when using the new team component.
- Make `java -jar jagent-playground.jar --proof --json` check run counts, owner questions, file reuse, replacement versions and unsubmitted business state. A failed invariant exits with an error.
- Add a silent 14-second playback, a static alternative and a social preview for the project tour.

## 0.5.0

First public release. Adds evidence-backed parallel team review, one human decision, opt-in branch rework, a record-aware Vue assistant, a single-JAR playground, bilingual browser playback and the Windows desktop workbench.
