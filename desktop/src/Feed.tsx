import { useRef, useState } from 'react'
import type { Post, PostKind } from '../shared/contracts'
import { useDesk } from './controller'
import { answered, canAttach, current, draftKey, kindNames, related, taskBy, type Draft } from './model'
import { Button, cx, Empty, Face, FileRow, Hit, IB, Icon, Options, Pill, Select, time } from './ui'

export function MessageRow({ m, full = false, mini = false }: { m: Post; full?: boolean; mini?: boolean }) {
  const { board, library, label, addr, openFile, message, inspect, go, setFilter } = useDesk()
  const file = board.files.find((f) => f.id === m.file)
  const quote = board.messages.find((v) => v.id === m.quote)
  const waiting = taskBy(board, m.from.id)?.pendingQuestion
  const decision =
    (board.data.question === m.id && !board.data.choice) || (waiting?.id === m.id && !!waiting.choices.length)
  const resolved = m.kind === 'question' && answered(board, m)
  const expired = m.kind === 'question' && !resolved && !current(board, m)
  const replyable =
    m.from.id !== 'me' && current(board, m) && !resolved && (m.kind !== 'question' || m.to === 'me')
  const author = label(m.from.agent)
  const tone =
    m.kind === 'question' && !resolved && !expired
      ? 'amber'
      : m.kind === 'delivery' || m.kind === 'pass'
        ? 'green'
        : m.kind === 'return'
          ? 'red'
          : 'purple'
  const kind = (
    <Pill tone={tone} className="msgKind">
      {resolved ? '已回复' : expired ? '已失效' : kindNames[m.kind]}
    </Pill>
  )
  const recipient = m.audience.find((v) => v.id === m.to)
  const destination = recipient ? label(recipient.agent) : addr(m.to)
  const detail = () => {
    setFilter('all')
    go('messages')
    requestAnimationFrame(() => document.getElementById(m.id)?.scrollIntoView({ block: 'center' }))
  }
  function reply() {
    if (decision) inspect(m.from.id)
    else if (replyable) message(m.from.id, m.id, full)
    else detail()
  }
  const attachment = file && (
    <Hit className="file-chip" icon="file" size={13} title={file.title} onClick={() => openFile(file.id)}>
      <span className="clip">{file.title}</span>
    </Hit>
  )
  const action = decision ? (
    <Button className="textbtn" onClick={reply}>
      处理
    </Button>
  ) : replyable ? (
    <IB label={`回复 ${author} · ${m.id}`} icon="reply" className="small" size={14} onClick={reply} />
  ) : null
  if (full || mini)
    return (
      <article id={m.id} className={cx('r gap12 fullMessage', mini && 'miniMsg')}>
        <Face roles={library.roles} id={m.from.agent} size={mini ? 24 : 32} />
        <div className="stack grow">
          <div className="r wrap gap6">
            <b>{author}</b>
            <small>{m.from.revision ? m.from.id + ' · v' + m.from.revision : ''}</small>
            <Icon name="forward" size={13} />
            <span className="muted">{destination}</span>
            {kind}
            <time className="end">{time(m.at)}</time>
          </div>
          {quote && (
            <Hit
              className="quoted"
              onClick={() => document.getElementById(quote.id)?.scrollIntoView({ block: 'center' })}
            >
              <span className="clip">
                {label(quote.from.agent)} · {quote.text}
              </span>
            </Hit>
          )}
          <p className="wrap">{m.text}</p>
          <div className="r">
            {attachment}
            <small>{m.id}</small>
            {m.to === 'all' && <small>送达 {m.audience.length} 位成员</small>}
            <span className="end">{action}</span>
          </div>
        </div>
      </article>
    )
  return (
    <div className="r feedRow">
      <Hit className="from-name" onClick={() => (m.from.revision ? inspect(m.from.id) : detail())}>
        <Face roles={library.roles} id={m.from.agent} size={22} />
        <b className="clip">{author}</b>
      </Hit>
      <Icon name="forward" size={13} />
      <span className="to-name clip">{destination}</span>
      {kind}
      <Hit className="msg-title grow" title={m.text} onClick={decision ? reply : detail}>
        <span className="clip">{m.text}</span>
      </Hit>
      {attachment}
      {action}
      <time>{time(m.at)}</time>
    </div>
  )
}

function Composer({ full }: { full: boolean }) {
  const {
    board,
    runtime,
    destination,
    setDestination,
    addr,
    composer,
    drafts,
    setDrafts,
    command,
    busy,
    toast,
  } = useDesk()
  const { to, quote } = destination
  const key = draftKey(runtime.namespace, board, destination)
  const [attach, setAttach] = useState<string>()
  const draft: Draft = drafts[key] ?? {
    text: '',
    kind: quote ? 'reply' : to === 'all' ? 'broadcast' : 'message',
  }
  const original = board.messages.find((m) => m.id === quote)
  const sources = board.files.filter((f) => canAttach(board, f.id, to))
  const valid =
    (!draft.file || sources.some((f) => f.id === draft.file)) &&
    (!quote || (!!original && current(board, original)))
  const canSend = !!draft.text.trim() && valid && (draft.kind !== 'delivery' || !!draft.file)
  const update = (patch: Partial<Draft>) => setDrafts((prev) => ({ ...prev, [key]: { ...draft, ...patch } }))
  const sending = useRef(false)
  const choose = (value: string) => {
    setDestination({ to: value })
    setAttach(undefined)
    requestAnimationFrame(() => composer.current?.focus())
  }
  async function send() {
    if (!canSend || busy || sending.current) return
    sending.current = true
    const value = await command({ type: 'post', input: { to, quote, ...draft, text: draft.text.trim() } })
    sending.current = false
    if (value) {
      setDrafts((prev) => {
        const result = { ...prev }
        delete result[key]
        return result
      })
      setAttach(undefined)
      if (quote) setDestination((old) => (old.to === to && old.quote === quote ? { to } : old))
      toast('已送达 · ' + addr(to))
    }
  }
  const recipients: [string, string][] = [
    ['atlas', '@ Atlas'],
    ...board.tasks.map((t) => [t.id, '@ ' + addr(t.id) + ' · ' + t.id] as [string, string]),
    ['all', '@ 全体开放成员'],
  ]
  return (
    <div className="comm-foot">
      {full && (
        <div className="r identities">
          <span className="muted">发件人</span>
          <Face id="me" size={22} />你<span className="end muted">Enter 发送 · Shift Enter 换行</span>
        </div>
      )}
      {original && (
        <div className="r reply-bar">
          <Icon name="reply" size={14} />
          <span className="clip">
            回复 {addr(to)} · {original.text}
          </span>
          <IB label="退出回复" icon="close" size={13} className="small end" onClick={() => choose(to)} />
        </div>
      )}
      {(attach === key || draft.file || draft.kind === 'delivery') && (
        <div className="r reply-bar">
          <Icon name="attach" size={15} />
          <Select
            label="选择交付物"
            value={draft.file ?? ''}
            items={[
              ['', sources.length ? '选择交付物' : '暂无可转发的交付物'],
              ...sources.map((f) => [f.id, f.title + ' · v' + f.version] as [string, string]),
            ]}
            change={(file) => update({ file: file || undefined })}
          />
          <IB
            label="移除附件"
            icon="close"
            className="small end"
            onClick={() => {
              setAttach(undefined)
              update({ file: undefined, kind: draft.kind === 'delivery' ? 'message' : draft.kind })
            }}
          />
        </div>
      )}
      {!valid && <small className="amber">提问、指派或交付已发生变化，请核对最新内容。</small>}
      <div className="r composer">
        <Select label="收件人" className="recipient-select" value={to} items={recipients} change={choose} />
        <i className="vr" />
        <textarea
          ref={composer}
          aria-label="消息内容"
          className="jinput"
          rows={1}
          disabled={busy}
          value={draft.text}
          maxLength={8000}
          onChange={(e) => update({ text: e.target.value })}
          placeholder={draft.kind === 'reply' ? '填写回复…' : '发送消息、提问，或选择交付物…'}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        {quote || to === 'all' ? (
          <small>{kindNames[draft.kind]}</small>
        ) : (
          <Select<PostKind>
            label="消息类型"
            value={draft.kind}
            items={[
              ['message', '消息'],
              ['question', '提问'],
              ['delivery', '交付'],
            ]}
            change={(kind) => update({ kind })}
          />
        )}
        <IB
          label="添加交付物"
          icon="attach"
          className="small"
          onClick={() => setAttach(attach === key ? undefined : key)}
        />
        <IB label="发送消息" icon="up" className="primary" disabled={!canSend || busy} onClick={send} />
      </div>
    </div>
  )
}

export function Feed({ full = false }: { full?: boolean }) {
  const { board, library, feedTab, setFeedTab, filter, setFilter, addr, label, openFile, go } = useDesk()
  const choices: [string, string][] = [
    ['all', '全部频道'],
    ['me', '发给我或由我发送'],
    ['atlas', 'Atlas'],
    ...board.tasks.map((t) => [t.id, addr(t.id) + ' · ' + t.id] as [string, string]),
  ]
  const posts = (filter === 'all' ? board.messages : related(board, filter)).toReversed()
  const unanswered = posts.filter(
    (m) => m.kind === 'question' && !answered(board, m) && current(board, m),
  ).length
  const files = board.files
    .filter((f) => filter === 'all' || f.by.id === filter || posts.some((p) => p.file === f.id))
    .toReversed()
  const events = board.events
    .filter((event) => filter === 'all' || event.actor === (taskBy(board, filter)?.spec.agent ?? filter))
    .toReversed()
  return (
    <>
      {full && (
        <div className="channels box-scroll stack">
          <div className="split">
            <h3>通信中心</h3>
            <IB icon="shrink" label="返回协作" onClick={() => go('team')} />
          </div>
          <small>筛选历史</small>
          {choices.map(([id, title]) => (
            <Hit className={cx('channel', filter === id && 'is-sel')} key={id} onClick={() => setFilter(id)}>
              {id === 'all' ? (
                <Icon name="inbox" />
              ) : (
                <Face roles={library.roles} id={taskBy(board, id)?.spec.agent ?? id} size={24} />
              )}
              <b className="clip">{title}</b>
              <span className="end muted">
                {id === 'all' ? board.messages.length : related(board, id).length}
              </span>
            </Hit>
          ))}
          <small>筛选不会更改下方的收件人。</small>
        </div>
      )}
      <section className={cx('feed', full && 'wideFeed')} aria-label="任务通信">
        <div className="split feed-top">
          <Options
            label="协作动态"
            value={feedTab}
            className="tabs"
            change={setFeedTab}
            items={[
              ['messages', '任务通信', '', unanswered],
              ['events', '事件流'],
              ['files', '文件库', '', files.length],
            ]}
          />
          <div className="r gap4">
            {!full && (
              <Select
                label="筛选历史"
                className="feed-filter"
                value={filter}
                items={choices}
                change={setFilter}
              />
            )}
            <IB
              icon={full ? 'shrink' : 'expand'}
              label={full ? '收起通信中心' : '展开通信中心'}
              onClick={() => go(full ? 'team' : 'messages')}
            />
          </div>
        </div>
        <div className="feed-content box-scroll" key={feedTab + filter}>
          {feedTab === 'messages' ? (
            posts.length ? (
              posts.map((m) => <MessageRow key={m.id} m={m} full={full} />)
            ) : (
              <Empty title="还没有消息" />
            )
          ) : feedTab === 'events' ? (
            events.length ? (
              events.map((e) => (
                <div className="r event-row" key={e.sequence}>
                  <span className="event-pin purple">
                    <Icon
                      name={e.kind === 'done' ? 'done' : e.kind === 'question' ? 'question' : 'waveform'}
                      size={14}
                    />
                  </span>
                  <b className="event-who clip">{label(e.actor)}</b>
                  <span className="clip grow">{e.text}</span>
                  <time>{time(e.at, true)}</time>
                </div>
              ))
            ) : (
              <Empty title="还没有事件" />
            )
          ) : files.length ? (
            <div className="filesPane">
              {files.map((f) => (
                <FileRow
                  key={f.id}
                  title={f.title}
                  open={() => openFile(f.id)}
                  meta={`${label(f.by.agent)} · v${f.version}${taskBy(board, f.by.id)?.output === f.id ? '' : ' · 历史版本'}`}
                />
              ))}
            </div>
          ) : (
            <Empty title="等待首次交付" icon="file" />
          )}
        </div>
        <Composer full={full} />
      </section>
    </>
  )
}
