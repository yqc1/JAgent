import type { ApiMethods } from './protocol'

export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) throw Error('标识符无效')
  return value
}

function reference(value: unknown) {
  if (value === undefined) return {}
  const ref = value as { panelId?: unknown; recordId?: unknown }
  const recordId = ref?.recordId
  if (
    typeof recordId !== 'string' ||
    !recordId.trim() ||
    recordId.length > 256 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(recordId)
  )
    throw Error('记录标识无效')
  return { record: { panelId: identifier(ref.panelId), recordId } }
}

export type Route = [string, unknown?]
export function route(method: keyof ApiMethods, args?: unknown): Route {
  const data = (args ?? {}) as Record<string, unknown>
  const id = () => identifier(data.id)
  switch (method) {
    case 'summaries':
      return ['/session-summaries']
    case 'health':
    case 'panels':
    case 'boards':
    case 'workers':
    case 'runs':
    case 'sessions':
      return ['/' + method]
    case 'impact':
      return [`/boards/${id()}/tasks/${identifier(data.task)}/impact`]
    case 'board':
      return [`/boards/${id()}`]
    case 'panel':
      return [`/panels/${id()}`]
    case 'run':
      return [`/runs/${id()}`]
    case 'session':
      return [`/sessions/${id()}`]
    case 'plan':
      return [
        '/plans',
        {
          ...(data.boardId === undefined ? {} : { boardId: identifier(data.boardId) }),
          goal: data.goal,
          ...(data.preset === undefined ? {} : { preset: identifier(data.preset) }),
          ...reference(data.record),
          ...(data.model === undefined ? {} : { model: identifier(data.model) }),
        },
      ]
    case 'create':
      return [
        '/boards',
        {
          id: id(),
          title: data.title,
          template: data.template,
          ...(data.preset === undefined ? {} : { preset: identifier(data.preset) }),
        },
      ]
    case 'command':
      return [
        `/boards/${id()}/commands`,
        {
          commandId: identifier(data.commandId),
          expectedVersion: data.expectedVersion,
          type: data.type,
          input: data.input,
        },
      ]
    case 'act':
      return [
        `/panels/${id()}/actions/${identifier(data.action)}`,
        { fields: data.fields, session: data.session },
      ]
    case 'start':
      if (data.autoTeam !== undefined && typeof data.autoTeam !== 'boolean') throw Error('自动协作选项无效')
      return [
        '/runs',
        {
          worker: identifier(data.worker),
          ...reference(data.record),
          task: data.task,
          session: data.session,
          ...(data.autoTeam === true ? { autoTeam: true } : {}),
          ...(data.model === undefined ? {} : { model: identifier(data.model) }),
        },
      ]
    case 'approve':
      return [`/runs/${id()}/approvals/${identifier(data.approval)}`, { allow: data.allow }]
    case 'cancel':
      return [`/runs/${id()}/cancel`, {}]
    case 'fork':
      return [`/sessions/${id()}/fork`, { destination: identifier(data.destination) }]
    default:
      throw Error('不支持的操作')
  }
}
