# Vue 3.5 integration

[完整中文文档](../sdk/vue/README.md) · [Travel assistant](../sdk/vue/example/TravelAssistant.vue) · [Java adapter](../jagent-server/src/main/java/dev/jagent/server/samples/EvidenceReview.java)

Install the release artifact into a Vue 3.5 application.

```sh
npm install https://github.com/yqc1/JAgent/releases/download/v0.12.0/jagent-vue-0.12.0.tgz
```

## Floating assistant

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { JAgentWidget, type WidgetHandle } from '@jagent/vue'
import '@jagent/vue/style.css'

const bot = ref<WidgetHandle>()
</script>
<template>
  <button type="button" @click="bot?.open('Check this request')">Ask</button>
  <JAgentWidget ref="bot" worker="finance" title="Travel desk" />
</template>
```

The SDK calls `/api/jagent` by default. Your same-origin gateway supplies the user's session and forwards authorized requests to the Java service's `/v1` prefix. Keep the upstream bearer and provider keys out of the browser. For a different prefix use `createJAgentClient({ baseUrl: '/your/path' })` and pass the result as `:client`. To include host-specific components, use the launcher, avatar, welcome, actions, composer, message, approval and panel slots. With no parent application, call `mountJAgentWidget({ worker: 'finance' })` and keep the handle to call `update` or `unmount`.

## Use an approved roster

When the host already maintains assistant profiles, use the [single-task Vue example](../sdk/vue/README.md#让已授权的员工处理一次任务) to start a named assignment and render its progress in `JAgentRun`. The exported client supports one to four text assistants per turn. A host gateway must authorize each ID for the signed-in user and rebuild the roster from its own records before forwarding the request. Upgrade the Java server first. The [HTTP contract](auto-team.md#configured-server) describes the change from 0.9 and its cost model. Web assistants run separately inside the desktop.

## Team review

This component targets a review preset that returns `projections.review`. The travel example includes one on BX-1043. Use the ordinary `JAgentBoard` for arbitrary teams.

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { JAgentTeamReview } from '@jagent/vue'
import '@jagent/vue/style.css'

const boardId = ref<string>()
</script>
<template>
  <JAgentTeamReview
    v-model:board-id="boardId"
    :record="{ panelId: 'travel', recordId: 'BX-1043' }"
    preset="evidence-review"
    title="Trip review"
    goal="Check the trip request and training notice"
    locale="en"
  />
</template>
```

The component previews a plan, shows each handoff, presents source choices, checks rework impact, and requests a decision on one specific artifact. The review projection includes `panelId` and `recordId`, which must match the selected business record. The locale controls the review UI. Role names, questions and evidence are supplied by your backend. The sample server returns those in Chinese. Pass a `fillDraft` callback for an explicit host update, and set `allowRework` to false if the host does not support a branch rerun.

When changing accounts, use a new client, component key and board ID. Only associate a board with the same panel and record. The reference identifies a record, it does not authorize access. Recheck scope for lists, streams, approvals and attachments. See [the API](api.md) and [security boundaries](../SECURITY.md).

## Connect an existing AG-UI text endpoint

```ts
import { createAgUiClient, mountJAgentWidget } from '@jagent/vue'
import '@jagent/vue/style.css'

const client = createAgUiClient({ url: '/api/chat' })
const widget = mountJAgentWidget({ client, worker: 'ag-ui' })
// On logout or teardown
widget.unmount()
client.dispose()
```

This adapter consumes the assistant text channel over POST and SSE. It supports cancellation, timeout and in-memory chat history. It does not execute frontend tools, resume interrupts or handle business approvals. [Protocol tests](../sdk/vue/tests/agui.test.ts) use the AG-UI schema and encoder. For the full review workflow, use the [Spring + Vue starter](../examples/spring-vue/) or the JAgent gateway.

Use `changes[].previous` for delivery comparisons and `changes[].before` for a guarded host draft. The panel applies all selected fields or none. Undo checks the proposed values again and refuses to overwrite subsequent user edits. Reset the component and client whenever the authenticated user changes.
