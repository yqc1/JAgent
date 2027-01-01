import { useCallback, useState, type Ref } from 'react'
import type { AutoStep, StepStatus } from '../auto-team'
import { cx, Hit, IB } from '../ui'
import { OfficeStage } from './OfficeStage'
import { chatSeats } from './state'
import '../styles/office.css'

type Props = {
  tasks: AutoStep[]
  live: boolean
  playing: boolean
  night: boolean
  toggleNight: () => void
  lead: string
  done: number
  selected?: string
  describe: (step: AutoStep) => string
  choose: (step: AutoStep) => void
  observe?: Ref<HTMLDivElement>
  label?: string
}

const tone: Record<StepStatus, string> = {
  running: 'blue',
  done: 'green',
  waiting: 'gray',
  failed: 'red',
  denied: 'red',
  skipped: 'gray',
  stopped: 'gray',
}

// The chat already owns the run, approval controls and reports. This view can only select a step.
export function ChatOffice({
  tasks,
  live,
  playing,
  night,
  toggleNight,
  lead,
  done,
  selected,
  describe,
  choose,
  observe,
  label = '本轮员工工位',
}: Props) {
  const [reset, setReset] = useState(0)
  const [still, setStill] = useState(false)
  const fallback = useCallback(() => setStill(true), [])
  const { states, seats } = chatSeats(tasks, live)
  const sign = done + '/' + tasks.length
  return (
    <div className="office chat-office" ref={observe} role="group" aria-label={label}>
      <OfficeStage
        frame={{ states, sign, playing, night, delivery: null }}
        reset={reset}
        onFallback={fallback}
      >
        {tasks.map((t, i) => {
          const status = describe(t)
          const caption = t.title + ' · ' + status
          const active = selected === t.id
          return (
            <Hit
              key={t.id}
              className={cx('office-pin', active && 'selected')}
              data-seat={seats[i]}
              data-task={t.id}
              data-state={t.status}
              title={caption}
              aria-label={caption}
              aria-pressed={active}
              onClick={() => choose(t)}
            >
              <b className="clip">{t.title}</b>
              <span className={t.status === 'running' && t.awaiting ? 'amber' : tone[t.status]}>
                {status}
              </span>
            </Hit>
          )
        })}
      </OfficeStage>
      <div className="chat-office-caption split">
        <span className="clip">主 Agent · {lead}</span>
        {!still && (
          <div className="r gap6">
            <IB
              icon={night ? 'sun' : 'moon'}
              label={night ? '切换到落日' : '切换到夜晚'}
              onClick={toggleNight}
            />
            <IB icon="focus" label="复位视角" onClick={() => setReset((n) => n + 1)} />
          </div>
        )}
      </div>
    </div>
  )
}
