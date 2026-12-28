import { useEffect, useLayoutEffect, useId, useRef, useState } from 'react'
import { permissions, permissionLevels, type PermissionLevel } from '../shared/permissions'
import { api, useDesk } from './controller'
import { Icon } from './ui'
import './styles/session-access.css'

export function useSessionAccess(session: string) {
  const { runtime, report, toast } = useDesk()
  const enabled = !!(runtime.personal && runtime.workspace)
  const namespace = runtime.namespace
  const identity = namespace + '/' + session
  const [saved, save] = useState<{ identity: string; level: PermissionLevel }>()
  const [changing, change] = useState(false)
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const mounted = useRef('')
  useEffect(() => {
    if (!enabled) return
    mounted.current = identity
    change(false)
    let closed = false
    fail(false)
    void api
      .sessionAccess(namespace, session)
      .then((level) => {
        if (!closed) save({ identity, level })
      })
      .catch((e) => {
        if (!closed) {
          fail(true)
          report(e)
        }
      })
    return () => {
      closed = true
      mounted.current = ''
    }
  }, [namespace, session, enabled, identity, report, attempt])
  const value = saved?.identity === identity ? saved.level : undefined
  const select = async (next: PermissionLevel) => {
    if (!value || changing || next === value) return
    change(true)
    try {
      const level = await api.sessionAccess(namespace, session, next)
      if (mounted.current === identity) {
        save({ identity, level })
        if (level !== value) toast('当前会话 · ' + permissions[level].name + '，从下一次发送开始生效。')
      }
    } catch (error) {
      if (mounted.current === identity) report(error)
    } finally {
      if (mounted.current === identity) change(false)
    }
  }
  return {
    enabled,
    level: value,
    ready: !enabled || (!!value && !changing),
    changing,
    select,
    failed,
    reload: () => retry((v) => v + 1),
  }
}

export function AccessPicker({
  access,
  disabled,
}: {
  access: ReturnType<typeof useSessionAccess>
  disabled: boolean
}) {
  const { runtime } = useDesk()
  const [open, expand] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const title = useId()
  const scope = runtime.workspace
  const { level, select, changing, failed, reload } = access
  useLayoutEffect(() => {
    const menu = popup.current
    if (!menu || !open) return
    const anchor = button.current
    if (!anchor) return
    const arrange = () => {
      const r = anchor.getBoundingClientRect()
      menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.left - 40)) + 'px'
      menu.style.maxHeight = Math.min(innerHeight - 16, Math.max(270, r.top - 18)) + 'px'
      menu.style.bottom =
        Math.max(8, Math.min(innerHeight - r.top + 10, innerHeight - menu.offsetHeight - 8)) + 'px'
    }
    arrange()
    const sizes = new ResizeObserver(arrange)
    sizes.observe(anchor)
    sizes.observe(menu)
    window.addEventListener('resize', arrange)
    document.addEventListener('scroll', arrange, true)
    menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    return () => {
      sizes.disconnect()
      window.removeEventListener('resize', arrange)
      document.removeEventListener('scroll', arrange, true)
    }
  }, [open])
  if (!scope || !access.enabled) return null
  const close = () => {
    popup.current?.hidePopover()
    button.current?.focus({ preventScroll: true })
  }
  const caption = failed
    ? '重新读取权限'
    : changing
      ? '等待确认'
      : level
        ? permissions[level].name
        : '读取权限'
  return (
    <>
      <button
        type="button"
        ref={button}
        className="access-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-level={level}
        disabled={disabled || changing || (!failed && !level)}
        aria-label={'访问权限 · ' + caption}
        title={'当前会话 · ' + caption}
        popoverTarget={failed ? undefined : title + '-list'}
        onClick={failed ? reload : undefined}
      >
        {caption}
        <Icon name="down" size={12} />
      </button>
      <div
        ref={popup}
        id={title + '-list'}
        className="access-popover"
        popover="auto"
        role="dialog"
        aria-labelledby={title}
        onToggle={(e) => expand(e.currentTarget.matches(':popover-open'))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            close()
            return
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:enabled'),
          )
          const i = items.indexOf(document.activeElement as HTMLButtonElement)
          e.preventDefault()
          items[
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? items.length - 1
                : (i + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
          ]?.focus()
        }}
      >
        <div className="split">
          <span id={title}>访问权限 · 当前会话</span>
          <button type="button" onClick={close} aria-label="关闭权限菜单">
            <Icon name="close" />
          </button>
        </div>
        <div role="menu" aria-labelledby={title}>
          {permissionLevels.map((id) => {
            const item = permissions[id]
            const reason =
              (id === 'workspace' || id === 'full') && !scope.write
                ? '当前工作目录为只读。'
                : id === 'full' && !scope.shells.length
                  ? '当前工作区未配置终端。'
                  : undefined
            return (
              <button
                type="button"
                key={id}
                role="menuitemradio"
                aria-checked={level === id}
                disabled={!!reason || disabled || changing}
                data-level={id}
                onClick={() => {
                  close()
                  void select(id)
                }}
              >
                <Icon name={item.icon} size={16} />
                <span>
                  <b>{item.name}</b>
                  <small>{reason ?? item.description}</small>
                </span>
                {level === id && <Icon name="check" size={16} />}
              </button>
            )
          })}
        </div>
        <p>仅限本会话主 Agent 和受派员工。新会话或重启后重置。创建员工、MCP 和网页提交仍需确认。</p>
      </div>
    </>
  )
}
