import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Roster } from '../shared/employee-route'
import { mentionChoices, type MentionDraft, type MentionEdit } from './employee-mentions'
import { Hit, Icon } from './ui'

export function useEmployeeMentions(
  roster: Roster | undefined,
  draft: MentionDraft,
  input: RefObject<HTMLTextAreaElement | null>,
  change: (text: string) => void,
  reject: () => void,
) {
  const id = useId()
  const [menu, show] = useState<{ text: string; at?: number; selected: number }>()
  const pending = useRef<MentionEdit | undefined>(undefined)
  const composing = useRef(false)
  const available = roster && !roster.damaged && !draft.localOnly && roster.people.some((p) => p.active)
  const plan = available && menu?.text === draft.text ? mentionChoices(roster, draft, menu.at) : undefined
  const selected = plan && menu ? Math.min(menu.selected, plan.choices.length - 1) : 0
  const option = plan ? id + '-' + selected : undefined

  useLayoutEffect(() => {
    if (option) document.getElementById(option)?.scrollIntoView({ block: 'nearest' })
  }, [option])
  useLayoutEffect(() => {
    const edit = pending.current
    pending.current = undefined
    if (edit?.text !== draft.text) return
    input.current?.focus()
    input.current?.setSelectionRange(edit.cursor, edit.cursor)
  }, [draft.text, input])

  function typed(el: HTMLTextAreaElement) {
    if (
      composing.current ||
      !available ||
      el.selectionStart !== el.selectionEnd ||
      !/[@＠]/.test(el.value.slice(Math.max(0, el.selectionEnd - 41), el.selectionEnd))
    )
      return show(undefined)
    show({ text: el.value, at: el.selectionEnd, selected: 0 })
  }
  function choose(index: number) {
    const edit = plan?.insert(plan.choices[index])
    show(undefined)
    if (!edit) return reject()
    pending.current = edit
    change(edit.text)
  }
  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      !menu ||
      !plan ||
      composing.current ||
      e.nativeEvent.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey
    )
      return
    const count = plan.choices.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      show({ ...menu, selected: (selected + (e.key === 'ArrowUp' ? -1 : 1) + count) % count })
    } else if (e.key === 'Escape') show(undefined)
    else if (e.key === 'Enter') choose(selected)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return {
    typed,
    keyDown,
    props: {
      'aria-autocomplete': available ? ('list' as const) : undefined,
      'aria-controls': plan ? id : undefined,
      'aria-activedescendant': option,
      onBlur: () => show(undefined),
      onSelect: () => {
        const el = input.current
        if (menu?.at !== undefined && (el?.selectionStart !== menu.at || el.selectionEnd !== menu.at))
          show(undefined)
      },
      onCompositionStart: () => {
        composing.current = true
        show(undefined)
      },
      onCompositionEnd: () => {
        composing.current = false
        if (input.current) typed(input.current)
      },
    },
    button: available && (
      <Hit
        className="ib mention-add"
        aria-label="点名员工"
        title="点名员工"
        aria-haspopup="listbox"
        aria-expanded={!!plan}
        aria-controls={plan ? id : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (plan) return show(undefined)
          input.current?.focus()
          if (!mentionChoices(roster, draft)) return reject()
          show({ text: draft.text, selected: 0 })
        }}
      >
        @
      </Hit>
    ),
    list: plan && (
      <div className="mention-picker">
        <div className="r gap8">
          <strong>点名员工</strong>
          <small className="grow">仅加入草稿</small>
          <small>↑ ↓ 选择　Enter 确认　Esc 收起</small>
        </div>
        <div id={id} role="listbox" aria-label="可点名的员工">
          {plan.choices.map((person, i) => (
            <button
              type="button"
              role="option"
              id={id + '-' + i}
              key={person.id}
              className="hit"
              aria-selected={selected === i}
              tabIndex={-1}
              title={person.name + ' · ' + person.duty}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <Icon name="person" size={16} />
              <strong className="clip">{person.name}</strong>
              <span className="clip grow">{person.duty}</span>
              {!person.automatic && <small>仅点名</small>}
            </button>
          ))}
        </div>
      </div>
    ),
  }
}
