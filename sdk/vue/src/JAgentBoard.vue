<script setup lang="ts">
import { computed, ref, watch, shallowRef, nextTick } from 'vue'
import { isPendingQuestion } from '../../shared/questions'
import TeamPlanner from './TeamPlanner.vue'
import { planCommand, planTitle } from '../../shared/plan'
import type { Action, BoardCommand, Post, Task, View, TeamPlan, RecordReference } from '../../shared/protocol'
import { useJAgent, type ComponentOptions } from './context'
import { JAgentError } from './client'
import { newId, statusText, tone, useAction, useResource, stamp } from './state'
import Icon from './Icon.vue'
import Message from './Message.vue'
import Prose from './Prose.vue'
import AssignmentForm from './AssignmentForm.vue'
import BoardMessages from './BoardMessages.vue'
const props = defineProps<
  ComponentOptions & { boardId?: string; fixed?: boolean; record?: RecordReference }
>()
const emit = defineEmits<{
  'update:boardId': [id: string]
  change: [view: View]
  command: [command: BoardCommand, view: View]
}>()
const client = useJAgent(props.client)
const plannerOpen = ref(false),
  initialGoal = ref('')
function planTeam(goal = '') {
  if (busy.value || editOpen.value) return
  initialGoal.value = goal
  plannerOpen.value = true
  creating.value = false
  failure.value = ''
}
function closePlan() {
  plannerOpen.value = false
  initialGoal.value = ''
  failure.value = ''
}
const {
  value: catalog,
  loading: listing,
  error: listError,
  refresh: loadList,
} = useResource((signal) => client.call('boards', undefined, { signal }))
const { busy, failure, perform, reset } = useAction()
const current = ref(props.boardId ?? ''),
  creating = ref(false),
  newTitle = ref('')
const id = computed(() => current.value || (props.fixed ? '' : (catalog.value?.boards[0]?.id ?? '')))
const title = computed(() => !id.value || creating.value)
const selection = ref(''),
  tab = ref<'tasks' | 'messages' | 'events'>('tasks')
const updating = ref(false),
  editing = shallowRef<Task>(),
  editOpen = ref(false),
  feedback = ref('')
const latest = shallowRef<View>()
const feed = ref<InstanceType<typeof BoardMessages>>()
const {
  value: snapshot,
  loading,
  error,
  refresh,
} = useResource(
  (signal) => (id.value ? client.call('board', { id: id.value }, { signal }) : Promise.resolve(undefined)),
  [id],
  15000,
)
const board = computed(() => latest.value?.board)
const task = computed(() => board.value?.tasks.find((t) => t.id === selection.value) ?? board.value?.tasks[0])
const file = computed(() => board.value?.files.find((f) => f.id === task.value?.output))
const questions = computed(() => {
  const snapshot = board.value
  return (
    snapshot?.messages.filter(
      (m) => m.to === 'me' && m.id !== snapshot.data.question && isPendingQuestion(snapshot, m),
    ) ?? []
  )
})
const asks = computed(() =>
  questions.value.filter((m) => m.from.id === task.value?.id && m.from.revision === task.value.revision),
)
const actions = computed<[Action, string][]>(() => {
  const t = task.value
  if (!t || t.managed) return []
  const items: [Action, string][] = []
  if (t.status === 'queued') items.push(['accept', '接收并执行'])
  if (['active', 'waiting', 'blocked'].includes(t.status)) items.push(['pause', '暂停'])
  if (['stopped', 'failed'].includes(t.status)) items.push(['retry', '重新执行'])
  if (t.status === 'paused') items.push(['resume', '恢复执行'])
  if (!['done', 'stopped'].includes(t.status)) items.push(['stop', '停止'])
  return items
})
function accept(view?: View) {
  if (!view || view.board.id !== id.value || view.board.version <= (latest.value?.board.version ?? -1)) return
  latest.value = view
  emit('change', view)
}
watch(snapshot, accept)
watch(
  () => props.boardId,
  (v) => {
    current.value = v ?? ''
  },
)
watch(
  id,
  () => {
    latest.value = undefined
    selection.value = feedback.value = ''
    editOpen.value = creating.value = false
    tab.value = 'tasks'
    reset()
  },
  { flush: 'sync' },
)
watch(error, (e) => {
  if (e && !snapshot.value) latest.value = undefined
})
watch(
  () => [task.value?.id, task.value?.output] as const,
  ([a, b], [x, y]) => {
    if (a !== x || b !== y) feedback.value = ''
  },
)
watch(
  () => latest.value?.board.id,
  (key, _, cleanup) => {
    if (!key) return
    let cancelled = false,
      wanted = 0
    async function sync() {
      if (updating.value || cancelled) return
      updating.value = true
      try {
        do {
          const desired = wanted
          await refresh()
          if (cancelled || desired === wanted) break
        } while (wanted > (board.value?.version ?? -1))
      } finally {
        if (!cancelled) updating.value = false
      }
    }
    const stop = client.watch('boards', key, board.value?.version ?? 0, (n) => {
      if (cancelled) return
      if ('version' in n) {
        wanted = Math.max(wanted, n.version)
        if (wanted > (board.value?.version ?? -1)) void sync()
      } else if ('gap' in n) void sync()
    })
    cleanup(() => {
      cancelled = true
      updating.value = false
      stop()
    })
  },
)
function reload() {
  void loadList()
  void refresh()
}
function closeEditor() {
  editOpen.value = false
  failure.value = ''
}
function choose(value: string) {
  current.value = value
  emit('update:boardId', value)
}
function create() {
  if (!newTitle.value.trim() || busy.value || props.fixed) return
  const input = { id: newId('board'), title: newTitle.value.trim(), template: 'blank' as const }
  void perform(
    (signal) => client.call('create', input, { signal }),
    (view) => {
      choose(view.board.id)
      accept(view)
      creating.value = false
      newTitle.value = ''
      void loadList()
    },
  )
}
function command(cmd: BoardCommand, done?: (view: View) => void) {
  if (!board.value || busy.value) return
  const request = {
    id: board.value.id,
    commandId: newId('cmd'),
    expectedVersion: board.value.version,
    ...cmd,
  }
  void perform(
    async (signal) => {
      try {
        return await client.call('command', request, { signal })
      } catch (e) {
        if (e instanceof JAgentError && e.status === 409 && !signal.aborted) await refresh()
        throw e
      }
    },
    (view) => {
      accept(view)
      emit('command', cmd, view)
      done?.(view)
    },
  )
}
async function dispatch(plan: TeamPlan, start: boolean) {
  if (
    busy.value ||
    plan.boardId !== (id.value || null) ||
    (plan.boardId && plan.expectedVersion !== board.value?.version)
  )
    return
  const op = planCommand(plan, start)
  const target = id.value || newId('board')
  let created = false
  await perform(
    async (signal) => {
      if (!plan.boardId) {
        if (props.fixed) throw Error('请先选择协作空间')
        await client.call(
          'create',
          { id: target, title: planTitle(plan.goal), template: 'blank' },
          { signal },
        )
        created = true
      }
      return client.call(
        'command',
        { id: target, commandId: newId('cmd'), expectedVersion: plan.expectedVersion, ...op },
        { signal },
      )
    },
    (view) => {
      if (!plan.boardId) choose(target)
      accept(view)
      selection.value = plan.steps[0].id
      tab.value = 'tasks'
      closePlan()
      emit('command', op, view)
      void loadList()
    },
  )
  if (failure.value) {
    const note = failure.value
    if (created) {
      choose(target)
      failure.value = note
      void loadList()
    }
    void refresh()
  }
}
function begin(t?: Task) {
  editing.value = t
  editOpen.value = true
  tab.value = 'tasks'
  failure.value = ''
}
function assign(cmd: BoardCommand) {
  command(cmd, (view) => {
    selection.value = editing.value?.id ?? view.board.tasks.at(-1)?.id ?? ''
    editOpen.value = false
  })
}
function review(verdict: 'pass' | 'return') {
  if (!task.value || !file.value) return
  command({
    type: 'review',
    input: {
      task: task.value.id,
      file: file.value.id,
      verdict,
      feedback: verdict === 'return' ? feedback.value.trim() : undefined,
    },
  })
}
function reply(m: Post) {
  tab.value = 'messages'
  void nextTick(() => feed.value?.reply(m))
}
defineExpose({ refresh: () => refresh(), planTeam })
</script>
<template>
  <section class="jg-kit jg-page jg-board" :data-theme="theme" aria-label="团队协作">
    <div class="jg-toolbar">
      <span class="jg-mark"><Icon name="users" :size="19" /></span>
      <select
        v-if="!fixed && catalog?.boards.length"
        class="jg-select jg-heading-select jg-grow"
        :value="id"
        aria-label="选择协作空间"
        :disabled="busy || plannerOpen"
        @change="choose(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="b in catalog.boards" :key="b.id" :value="b.id">{{ b.title }}</option>
      </select>
      <h2 v-else class="jg-title jg-grow">{{ board?.title ?? '协作空间' }}</h2>
      <slot name="toolbar" :board="board" />
      <button
        v-if="catalog?.library.roles.length && !plannerOpen && !editOpen && (!fixed || !!board)"
        type="button"
        class="jg-btn jg-soft"
        :disabled="busy"
        @click="planTeam()"
      >
        <Icon name="spark" />任务分工
      </button>
      <button
        v-if="!fixed && id && !plannerOpen"
        type="button"
        class="jg-btn jg-icon-btn"
        title="新建协作空间"
        aria-label="新建协作空间"
        :disabled="busy"
        @click="creating = !creating"
      >
        <Icon name="folderPlus" />
      </button>
      <button
        type="button"
        class="jg-btn jg-icon-btn"
        title="刷新协作空间"
        aria-label="刷新协作空间"
        :disabled="busy || loading"
        @click="reload"
      >
        <Icon name="refresh" />
      </button>
    </div>
    <Message :error="listError" :loading="listing && !catalog" @retry="loadList()" />
    <Message :error="error" :loading="loading && !board && !!id" @retry="refresh()" />
    <TeamPlanner
      v-if="plannerOpen && catalog && (!fixed || id)"
      :client="client"
      :catalog="catalog"
      :board-id="id || undefined"
      :version="board?.version"
      :record="record"
      :initial="initialGoal"
      :busy="busy"
      @dispatch="dispatch"
      @close="closePlan"
    />
    <div v-if="title && catalog && !fixed && !plannerOpen" class="jg-row jg-wrap jg-create">
      <input
        v-model="newTitle"
        class="jg-input jg-grow"
        aria-label="协作空间名称"
        placeholder="输入协作空间名称"
        maxlength="80"
        :disabled="busy"
        @keydown.enter.prevent="
          (e) => {
            if (!e.isComposing) create()
          }
        "
      />
      <button type="button" class="jg-btn jg-primary" :disabled="!newTitle.trim() || busy" @click="create">
        创建空间
      </button>
    </div>
    <Message v-if="fixed && !id" error="请指定协作空间编号" />
    <Message :error="failure" />
    <template v-if="board && catalog && latest">
      <div v-show="!plannerOpen" class="jg-stack">
        <slot name="summary" :board="board" :view="latest" />
        <div class="jg-row jg-wrap">
          <div class="jg-segment" role="group" aria-label="协作视图">
            <button type="button" class="jg-btn" :aria-pressed="tab === 'tasks'" @click="tab = 'tasks'">
              任务 {{ board.tasks.length }}
            </button>
            <button type="button" class="jg-btn" :aria-pressed="tab === 'messages'" @click="tab = 'messages'">
              消息 <span v-if="questions.length" class="jg-count">{{ questions.length }}</span>
            </button>
            <button type="button" class="jg-btn" :aria-pressed="tab === 'events'" @click="tab = 'events'">
              动态
            </button>
          </div>
          <span class="jg-grow" />
          <button
            v-if="catalog.library.roles.length && !editOpen"
            type="button"
            class="jg-btn jg-primary"
            :disabled="busy"
            @click="begin()"
          >
            <Icon name="add" />指派任务
          </button>
        </div>
        <div v-show="tab === 'tasks'" class="jg-stack">
          <AssignmentForm
            v-if="editOpen"
            :task="editing"
            :record-id="record?.recordId"
            :library="catalog.library"
            :tasks="board.tasks"
            :variables="latest.variables"
            :busy="busy"
            @assign="assign"
            @close="closeEditor"
          />
          <div v-else-if="task" class="jg-split">
            <div class="jg-list">
              <button
                v-for="t in board.tasks"
                :key="t.id"
                type="button"
                class="jg-item"
                :aria-pressed="t.id === task.id"
                :disabled="busy"
                @click="selection = t.id"
              >
                <span class="jg-row"
                  ><strong class="jg-clip">{{ t.spec.title }}</strong
                  ><span class="jg-grow" /><span class="jg-pill" :data-tone="tone(t.status)">{{
                    statusText(t.status)
                  }}</span></span
                >
                <span class="jg-note jg-clip"
                  >{{ t.id }} ·
                  {{ catalog.library.roles.find((r) => r.id === t.spec.agent)?.label ?? t.spec.agent }}</span
                >
              </button>
            </div>
            <div class="jg-stack">
              <div class="jg-row jg-wrap">
                <h3 class="jg-subtitle">{{ task.spec.title }}</h3>
                <span class="jg-pill" :data-tone="tone(task.status)">{{ statusText(task.status) }}</span>
                <span class="jg-grow" />
                <button
                  v-if="!task.managed && !['active', 'waiting'].includes(task.status)"
                  type="button"
                  class="jg-btn"
                  :disabled="busy"
                  @click="begin(task)"
                >
                  改派
                </button>
              </div>
              <div v-if="task.status !== 'done'" class="jg-note">{{ task.summary }}</div>
              <div v-if="task.waitingFor?.length" class="jg-row jg-wrap">
                <span class="jg-note">等待前置交付</span>
                <button
                  v-for="dep in task.waitingFor"
                  :key="dep"
                  type="button"
                  class="jg-btn jg-soft jg-small"
                  @click="selection = dep"
                >
                  <Icon name="branch" :size="14" />{{
                    board.tasks.find((t) => t.id === dep)?.spec.title ?? dep
                  }}
                </button>
              </div>
              <div>{{ task.spec.goal }}</div>
              <details class="jg-details">
                <summary>任务配置 · v{{ task.revision }}</summary>
                <div>
                  执行器 {{ task.spec.model }} · 工具 {{ task.spec.tools.join('、') || '无' }} · 技能
                  {{ task.spec.skills.join('、') || '无' }}
                </div>
                <div v-if="task.spec.deps.length">前置任务 {{ task.spec.deps.join('、') }}</div>
                <pre class="jg-code">{{ task.resolved }}</pre>
              </details>
              <div v-for="q in asks" :key="q.id" class="jg-approval">
                <div>{{ q.text }}</div>
                <div v-if="task.pendingQuestion?.choices.length" class="jg-row jg-wrap">
                  <button
                    v-for="choice in task.pendingQuestion.choices"
                    :key="choice"
                    type="button"
                    class="jg-btn jg-soft"
                    :disabled="busy"
                    @click="
                      command({
                        type: 'post',
                        input: { kind: 'reply', to: task.id, quote: q.id, text: choice },
                      })
                    "
                  >
                    {{ choice }}
                  </button>
                </div>
                <button v-else type="button" class="jg-btn jg-soft" @click="reply(q)">回答问题</button>
              </div>
              <div v-if="file" class="jg-inset jg-output">
                <strong>{{ file.title }} · v{{ file.version }}</strong>
                <slot name="artifact" :file="file" :task="task"><Prose :text="file.text" controls /></slot>
              </div>
              <div v-if="task.status === 'review' && !task.managed" class="jg-stack">
                <textarea
                  v-model="feedback"
                  class="jg-input"
                  rows="2"
                  placeholder="退回时请填写修改建议"
                  aria-label="复核意见"
                  maxlength="2000"
                />
                <div class="jg-row jg-end">
                  <button
                    type="button"
                    class="jg-btn jg-stroke"
                    :disabled="!feedback.trim() || busy"
                    @click="review('return')"
                  >
                    退回修改
                  </button>
                  <button type="button" class="jg-btn jg-primary" :disabled="busy" @click="review('pass')">
                    <Icon name="check" />通过复核
                  </button>
                </div>
              </div>
              <slot name="task" :task="task" :board="board" />
              <div v-if="actions.length" class="jg-row jg-wrap">
                <button
                  v-for="[act, label] in actions"
                  :key="act"
                  type="button"
                  class="jg-btn"
                  :class="act === 'stop' ? 'jg-danger' : 'jg-soft'"
                  :disabled="busy"
                  @click="command({ type: act, input: { task: task.id } })"
                >
                  {{ label }}
                </button>
              </div>
            </div>
          </div>
          <Message
            v-else
            :empty="
              catalog.library.roles.length
                ? '还没有任务。指派首个任务，选择执行角色和权限。'
                : '业务系统尚未注册协作角色'
            "
          />
        </div>
        <BoardMessages
          v-show="tab === 'messages'"
          :key="board.id"
          ref="feed"
          :roles="catalog.library.roles"
          :board="board"
          :busy="busy"
          @post="command"
        />
        <div v-if="tab === 'events'" class="jg-feed">
          <div v-for="ev in board.events.slice().reverse()" :key="ev.sequence" class="jg-post">
            <div class="jg-note">{{ ev.actor }} · {{ stamp(ev.at) }}</div>
            <div>{{ ev.text }}</div>
          </div>
          <Message v-if="!board.events.length" empty="还没有协作动态" />
        </div>
      </div>
    </template>
  </section>
</template>
