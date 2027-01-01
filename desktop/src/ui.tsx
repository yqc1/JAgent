import * as Dialog from '@radix-ui/react-dialog'
import { useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react'
import type { Role, Status } from '../shared/contracts'
import { glyphs } from './glyphs'

export const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(' ')
export const vars = (values: Record<string, string | number>) => values as CSSProperties
export const states: Record<Status, [string, string, string]> = {
  done: ['已完成', 'green', 'done'],
  waiting: ['待回复', 'amber', 'question'],
  active: ['执行中', 'purple', 'waveform'],
  blocked: ['等前置任务', 'gray', 'clock'],
  queued: ['待接收', 'blue', 'inbox'],
  paused: ['已暂停', 'gray', 'pause'],
  review: ['待复核', 'blue', 'eye'],
  failed: ['需处理', 'red', 'triangle'],
  stopped: ['已停止', 'gray', 'stop'],
}
export const time = (at: number, seconds = false) =>
  new Date(at).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: seconds ? '2-digit' : undefined,
    hour12: false,
  })
export const errorText = (reason: unknown) => {
  const text = String(reason).split('Error: ').at(-1) || '请求失败'
  return text.includes('fetch failed') ? '无法连接本机 Java 服务，请重新连接。' : text
}
export function Icon({ name, size = 16, stroke = 1.7 }: { name?: string; size?: number; stroke?: number }) {
  if (!name) return null
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={['ell', 'more', 'dots'].includes(name) ? 3 : stroke}
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    >
      <path d={glyphs[name] ?? glyphs.circle} />
    </svg>
  )
}
export function Brand() {
  return (
    <span className="wordmark">
      <svg className="brand" viewBox="0 0 28 28" aria-hidden="true" fill="currentColor">
        <path
          d="M5 2.3h17.5a2.7 2.7 0 0 1 2.4 3.9L22.5 11H7.1a3 3 0 0 1-2.8-4.1L5.8 4h-1z"
          transform="translate(-1 0)"
        />
        <path d="M21.3 13.4l-4 8.1c-1.3 2.8-3.8 4.3-6.9 4.3H5.2c-2.5 0-3.9-2.1-2.9-4.2l2-4h5.1c1.6 0 2.8-.8 3.5-2.2l1-2z" />
      </svg>
      JAgent
    </span>
  )
}
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; size?: number }
export function Hit({ icon, size, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={cx('hit', className)} {...rest}>
      <Icon name={icon} size={size} />
      {children}
    </button>
  )
}
export function Button({ className, ...rest }: ButtonProps) {
  return <Hit className={cx('btn', className)} {...rest} />
}
export function IB({ label, className, size = 17, ...rest }: ButtonProps & { label: string }) {
  return <Hit className={cx('ib', className)} aria-label={label} title={label} size={size} {...rest} />
}
export function Face({
  id,
  size = 26,
  roles = [],
  className,
}: {
  id: string
  size?: number
  roles?: Role[]
  className?: string
}) {
  const avatar = roles.find((role) => role.id === id)?.avatar ?? id
  const name = ['lumen', 'echo', 'nova', 'vega', 'iris', 'orion', 'flux', 'atlas'].includes(avatar)
    ? avatar
    : 'atlas'
  if (id === 'me')
    return (
      <span className={cx('portrait human', className)} style={vars({ '--sz': size + 'px' })} aria-label="你">
        我
      </span>
    )
  return (
    <img
      className={cx('portrait', className)}
      style={vars({ '--sz': size + 'px' })}
      src={`./portraits/${name}${size === 26 && devicePixelRatio <= 1 ? '-26' : ''}.png`}
      alt=""
      draggable={false}
    />
  )
}
type Box = { children?: ReactNode; className?: string }
export function Pill({ children, tone = '', icon, className }: Box & { tone?: string; icon?: string }) {
  return (
    <span className={cx('pill', tone, className)}>
      {icon === 'dot' ? <i className="dot" /> : <Icon name={icon} size={13} />}
      {children}
    </span>
  )
}
export function State({ value, className = 'open' }: { value: Status; className?: string }) {
  const [label, tone, icon] = states[value]
  return (
    <Pill tone={tone} icon={icon} className={className}>
      {label}
    </Pill>
  )
}
export function Field({
  label,
  id,
  hint,
  className,
  children,
}: Box & { label: ReactNode; id?: string; hint?: ReactNode }) {
  return (
    <div className={cx('fgroup', className)}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="fhelp">{hint}</span>}
    </div>
  )
}
export type ChoiceDetail = {
  icon?: string
  name?: string
  note?: string
  badge?: string
}

export function Select<T extends string>({
  label,
  caption,
  describe,
  id,
  value,
  items,
  change,
  disabled,
  className,
}: {
  label: string
  caption?: string
  describe?: (key: T) => ChoiceDetail | undefined
  id?: string
  value: T
  items: ReadonlyArray<readonly [T, string, boolean?]>
  change: (value: T) => void
  disabled?: boolean
  className?: string
}) {
  const title = items.find(([key]) => key === value)?.[1]
  const choices = items.map(([key, title, off]) => {
    const detail = describe?.(key)
    if (!detail)
      return (
        <option key={key} value={key} disabled={off}>
          {title}
        </option>
      )
    const { icon, name = title, note, badge } = detail
    return (
      <option
        key={key}
        value={key}
        disabled={off}
        aria-label={[name, note, badge].filter(Boolean).join(' · ')}
      >
        {icon && (
          <span className="choice-symbol">
            <Icon name={icon} size={17} />
          </span>
        )}
        <span className="choice-copy" data-note={note}>
          {name}
        </span>
        {badge && <span className="choice-badge" data-label={badge} />}
      </option>
    )
  })
  return (
    <span className={cx('jselect', className)}>
      <select
        id={id}
        className="ja-picker"
        data-detailed={!!describe || undefined}
        aria-label={label}
        title={title}
        value={value}
        disabled={disabled}
        onChange={(e) => change(e.target.value as T)}
      >
        {/* The first button of a customizable select is inert. Its text can truncate independently of the menu. */}
        <button type="button" className="select-caption" tabIndex={-1}>
          {caption ?? title}
        </button>
        {describe ? (
          <optgroup label={label}>
            <legend>{label}</legend>
            {choices}
          </optgroup>
        ) : (
          choices
        )}
      </select>
      <Icon name="down" size={14} />
    </span>
  )
}

export function Check({
  label,
  checked,
  change,
  disabled,
  children,
}: Box & { label: string; checked: boolean; change: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className="tick check">
      <input
        aria-label={label}
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => change(e.target.checked)}
      />
      <span className="mark">
        <Icon name="check" size={13} stroke={2.5} />
      </span>
      {children !== undefined ? <span>{children}</span> : null}
    </label>
  )
}

export function Options<T extends string>({
  label,
  items,
  value,
  change,
  className = 'segments',
}: {
  label: string
  items: ReadonlyArray<readonly [T, string, string?, number?]>
  value: T
  change: (value: T) => void
  className?: string
}) {
  return (
    <div className={className} role="group" aria-label={label}>
      {items.map(([id, title, icon, count]) => (
        <Hit
          key={id}
          className={id === value ? 'is-on' : ''}
          icon={icon}
          aria-pressed={id === value}
          onClick={() => change(id)}
        >
          {title}
          {!!count && <span className="badge">{count}</span>}
        </Hit>
      ))}
    </div>
  )
}
export function Notice({
  title,
  children,
  tone = 'purple',
  icon = 'info',
}: Box & { title: string; tone?: string; icon?: string }) {
  return (
    <div className={cx('notice', tone)}>
      <span>
        <Icon name={icon} size={17} />
      </span>
      <div className="stack tight">
        <b>{title}</b>
        {children && <span>{children}</span>}
      </div>
    </div>
  )
}
export function Empty({
  title,
  hint,
  children,
  icon = 'inbox',
}: Box & { title: string; hint?: string; icon?: string }) {
  return (
    <div className="empty">
      <Icon name={icon} size={27} />
      <b>{title}</b>
      {hint && <small>{hint}</small>}
      {children}
    </div>
  )
}
export function KV({ label, children }: Box & { label: string }) {
  return (
    <div className="split kv">
      <span>{label}</span>
      <div>{children}</div>
    </div>
  )
}
export function FileRow({
  title,
  meta,
  open,
  icon = 'file',
  tone = 'blue',
}: {
  title: string
  meta: string
  open: () => void
  icon?: string
  tone?: string
}) {
  return (
    <Hit className="file-row" onClick={open}>
      <span className={cx('square', tone)}>
        <Icon name={icon} size={17} />
      </span>
      <span className="stack tight grow">
        <b className="clip">{title}</b>
        <small className="clip">{meta}</small>
      </span>
      <Icon name="right" size={15} />
    </Hit>
  )
}

export function Modal({
  title,
  icon,
  close,
  children,
  className,
  footer,
  side,
  subtitle,
  origin,
}: Box & {
  title: string
  icon?: string
  close: () => void
  footer?: ReactNode
  side?: 'left' | 'right'
  subtitle?: string
  origin?: HTMLElement | null
}) {
  const previous = useRef(origin ?? document.activeElement)
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal container={document.getElementById('overlays')}>
        <Dialog.Overlay className={cx('scrim', !!side && 'side-scrim', side)}>
          <Dialog.Content
            className={cx(side ? 'side-content' : 'dialog', className)}
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              const field = (event.target as HTMLElement).querySelector<HTMLElement>('[data-initial-focus]')
              if (field) {
                event.preventDefault()
                field.focus()
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              // A command such as “发消息” may have already focused its destination.
              const active = document.activeElement
              if (
                active &&
                active !== document.body &&
                active.isConnected &&
                !(event.target as HTMLElement).contains(active)
              )
                return
              const trigger = previous.current
              if (trigger instanceof HTMLElement && trigger.isConnected)
                trigger.focus({ preventScroll: true })
            }}
          >
            {side ? (
              <Dialog.Title className="sr-only">{title}</Dialog.Title>
            ) : (
              <div className="split dialog-head">
                <Dialog.Title className="r">
                  <Icon name={icon} size={21} />
                  {title}
                  {subtitle && <span className="top-id">{subtitle}</span>}
                </Dialog.Title>
                <IB icon="close" label="关闭" onClick={close} />
              </div>
            )}
            {children}
            {footer && <div className="dialog-foot">{footer}</div>}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
