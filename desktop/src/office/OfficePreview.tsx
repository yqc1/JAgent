import { useLayoutEffect, useRef, useState } from 'react'
import type { AutoStep } from '../auto-team'
import { useCrewMotion } from '../controller'
import { Button, Hit, Icon, Modal } from '../ui'
import { ChatOffice } from './ChatOffice'

// This example has no session, employee IDs, execution callbacks or access to the user's draft.
function example(delayed: boolean): AutoStep[] {
  const stock = 20 - 2
  const incoming = delayed ? 0 : 24
  const order = 112 - stock - incoming
  return [
    {
      id: 'stock',
      title: '库存核对员',
      status: 'done',
      after: [],
      assignment: '库存快照 WH-18',
      text: `华东仓现有 20 件，冻结 2 件，可用 ${stock} 件。交期变化不影响这份库存快照。`,
    },
    {
      id: 'transit',
      title: '在途核查员',
      status: 'done',
      after: [],
      assignment: '采购回执 PO-208',
      text: delayed
        ? '供应商将 24 件货物从第 3 天推迟至第 18 天送达，已超出本期 14 天的范围。'
        : '供应商确认 24 件货物在第 3 天到仓，计入本期 14 天的可用量。',
    },
    {
      id: 'order',
      title: '补货建议员',
      status: 'done',
      after: ['stock', 'transit'],
      assignment: `建议补货 ${order} 件`,
      text: `需求 112 − 可用 ${stock} − 本期在途 ${incoming} = ${order} 件`,
    },
  ]
}

export function OfficePreview({ close }: { close: () => void }) {
  const crewMotion = useCrewMotion()
  const [delayed, delay] = useState(false)
  const [selected, select] = useState('order')
  const [night, setNight] = useState(false)
  const [override, play] = useState<boolean>()
  const playing = override ?? crewMotion.enabled
  const details = useRef<HTMLDivElement>(null)
  const follow = useRef('')
  const tasks = example(delayed)
  const current = tasks.find((task) => task.id === selected)!
  const advice = current.id === 'order'
  // The link that opened a source disappears. Keep focus on its return link and vice versa.
  function inspect(id: string) {
    follow.current = selected
    select(id)
  }
  useLayoutEffect(() => {
    if (!follow.current) return
    details.current?.querySelector<HTMLButtonElement>(`[data-target="${follow.current}"]`)?.focus()
    follow.current = ''
  }, [selected])
  const describe = (task: AutoStep) =>
    !delayed ? '已完成' : task.id === 'stock' ? '沿用' : task.id === 'transit' ? '已更新' : '已重算'
  return (
    <Modal
      title="办公室演练"
      subtitle="本地示例 · 不调用模型，不创建员工"
      icon="cube"
      className="office-preview"
      close={close}
    >
      <div className="jbody crew">
        <ChatOffice
          tasks={tasks}
          live={false}
          playing={playing}
          night={night}
          toggleNight={() => setNight(!night)}
          lead="核对未来 14 天的补货量"
          done={tasks.length}
          selected={selected}
          describe={describe}
          choose={(task) => select(task.id)}
          label="示例员工工位"
        />
        <div className="example-delivery" ref={details}>
          <div aria-live="polite" aria-atomic="true">
            <div className="r gap6">
              <Icon name="users" size={16} />
              <b>{current.title}</b>
              <small>{describe(current)}</small>
            </div>
            <h3>{current.assignment}</h3>
            <p>{current.text}</p>
            {advice && delayed && <p className="amber">24 件延至第 18 天到仓，建议比原来多补 24 件。</p>}
          </div>
          {advice ? (
            <div className="example-references">
              {tasks
                .filter((task) => current.after.includes(task.id))
                .map((task) => (
                  <Hit key={task.id} icon="file" data-target={task.id} onClick={() => inspect(task.id)}>
                    {task.assignment}
                    <Icon name="right" size={14} />
                  </Hit>
                ))}
            </div>
          ) : (
            <Button className="tonal" data-target="order" onClick={() => inspect('order')}>
              查看补货建议
            </Button>
          )}
        </div>
      </div>
      <div className="dialog-foot">
        <Button className="ghost small" icon={playing ? 'pause' : 'play'} onClick={() => play(!playing)}>
          {playing ? '暂停动效' : '开启动效'}
        </Button>
        <small>{delayed ? '实际派工后，可在协作卡点「办公室」查看交付。' : '点工位查看交付'}</small>
        <Button
          className="primary"
          onClick={() => {
            delay(!delayed)
            select('order')
          }}
        >
          {delayed ? '恢复原交期' : '模拟到货延期'}
        </Button>
      </div>
    </Modal>
  )
}
