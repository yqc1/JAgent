import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { transfers } from './office/state'
import type { Address, Post, PostKind } from '../shared/contracts'
import { audienceChanges, broadcastAudience, draftAudience, type Recipient } from '../../sdk/shared/broadcast'
import { Broadcast } from './Broadcast'
import { DiscardDraft } from './DiscardDraft'
import { useDesk } from './controller'
import {
  answered,
  archivedOptions,
  assigned,
  assignmentTitle,
  canAttach,
  current,
  destinationFor,
  draftKey,
  expiredDestination,
  kindNames,
  related,
  taskBy,
  type Draft,
} from './model'
import { Button, cx, Empty, Face, FileRow, Hit, IB, Icon, Options, Pill, Select, time } from './ui'

export function MessageRow({
  m,
  full = false,
  mini = false,
  replayable = false,
}: {
  m: Post
  full?: boolean
  mini?: boolean
  replayable?: boolean
}) {
  const { board, library, label, addr, openFile, message, inspect, showPost, replayTransfer } = useDesk()
  const file = board.files.find((f) => f.id === m.file)
  const quote = board.messages.find((v) => v.id === m.quote)
  const waiting = taskBy(board, m.from.id)?.pendingQuestion
  const active = assigned(board, m.from)
  const decision =
    active &&
    ((board.data.question === m.id && !board.data.choice) ||
      (waiting?.id === m.id && !!waiting.choices.length))
  const resolved = m.kind === 'question' && answered(board, m)
  const expired = m.kind === 'question' && !resolved && !current(board, m)
  const replyable =
    m.from.id !== 'me' && current(board, m) && !resolved && (m.kind !== 'question' || m.to === 'me')
  const author = label(m.from.agent)
  const needsId = (address: Address) =>
    !!address.revision &&
    (!assigned(board, address) ||
      board.tasks.some((t) => t.id !== address.id && label(t.spec.agent) === label(address.agent)))
  const describe = (address: Address) =>
    [
      label(address.agent),
      address.revision ? address.id + ' · v' + address.revision : '',
      address.revision ? assignmentTitle(board, address) : '',
      !assigned(board, address) ? '历史指派' : '',
    ]
      .filter(Boolean)
      .join(' · ')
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
  const oldTarget = recipient && !assigned(board, recipient)
  const both =
    !!m.from.revision && !!recipient?.revision && m.from.id !== recipient.id && author === destination
  const showFrom = both || needsId(m.from)
  const showTo = recipient && (both || needsId(recipient))
  const route = describe(m.from) + ' → ' + (recipient ? describe(recipient) : destination)
  const detail = () => showPost(m.id)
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
    <IB
      label={`回复 ${author}${showFrom ? ' · ' + m.from.id : ''} · ${m.id}`}
      icon="reply"
      className="small"
      size={14}
      onClick={reply}
    />
  ) : null
  if (full || mini)
    return (
      <article id={m.id} tabIndex={-1} className={cx('r gap12 fullMessage', mini && 'miniMsg')}>
        <Face roles={library.roles} id={m.from.agent} size={mini ? 24 : 32} />
        <div className="stack grow">
          <div className="r wrap gap6">
            <b title={describe(m.from)}>{author}</b>
            {m.from.revision > 0 && (
              <small>
                {m.from.id} · v{m.from.revision}
                {!active && ' · 历史指派'}
              </small>
            )}
            <Icon name="forward" size={13} />
            <span className="muted" title={recipient ? describe(recipient) : destination}>
              {destination}
            </span>
            {recipient && recipient.revision > 0 && (
              <small>
                {recipient.id} · v{recipient.revision}
                {oldTarget && ' · 历史指派'}
              </small>
            )}
            {kind}
            <time className="end">{time(m.at)}</time>
          </div>
          {(!active || oldTarget || both) && (
            <small className="wrap">
              {(m.from.revision && assignmentTitle(board, m.from)) || author}
              {' → '}
              {(recipient?.revision && assignmentTitle(board, recipient)) || destination}
            </small>
          )}
          {quote && (
            <Hit className="quoted" onClick={() => showPost(quote.id)}>
              <span className="clip">
                {describe(quote.from)} · {quote.text}
              </span>
            </Hit>
          )}
          <p className="wrap">{m.text}</p>
          <div className="r wrap">
            {attachment}
            {replayable && (
              <Hit
                icon="cube"
                className="textbtn post-replay"
                size={14}
                aria-label={'在办公室回放 ' + m.id}
                onClick={() => replayTransfer(m.id)}
              >
                办公室回放
              </Hit>
            )}
            <small>{m.id}</small>
            {m.to === 'all' && <small>送达 {m.audience.length} 位成员</small>}
            <span className="end">{action}</span>
          </div>
        </div>
      </article>
    )
  return (
    <div className="r feedRow" title={route}>
      <Hit
        className="from-name"
        title={describe(m.from)}
        onClick={() => (m.from.revision && active ? inspect(m.from.id) : detail())}
      >
        <Face roles={library.roles} id={m.from.agent} size={22} />
        <span className="message-peer">
          <b className="clip">{author}</b>
          {!!showFrom && (
            <small>
              {m.from.id}
              {!active && ' 旧'}
            </small>
          )}
        </span>
      </Hit>
      <Icon name="forward" size={13} />
      <span className={cx('to-name message-peer', !!showTo && 'task-peer')}>
        <span className="clip">{destination}</span>
        {!!showTo && (
          <small>
            {recipient.id}
            {oldTarget && ' 旧'}
          </small>
        )}
      </span>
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
    label,
    composer,
    drafts,
    setDrafts,
    command,
    busy,
    toast,
  } = useDesk()
  const { to, quote, recipient } = destination
  const key = draftKey(runtime.namespace, board, destination)
  const [attach, setAttach] = useState<string>()
  const draft: Draft = drafts[key]?.draft ?? {
    text: '',
    kind: quote ? 'reply' : to === 'all' ? 'broadcast' : 'message',
  }
  const original = board.messages.find((m) => m.id === quote)
  const archived = archivedOptions(runtime.namespace, board, drafts, destination)
  const expired = expiredDestination(board, destination)
  const originalName = recipient?.revision
    ? label(recipient.agent) + ' · ' + recipient.id + ' v' + recipient.revision
    : addr(to)
  const sources = board.files.filter((f) => canAttach(board, f.id, to))
  const audience = to === 'all' ? broadcastAudience(board) : []
  const previous = drafts[key]?.audience
  const changes = audienceChanges(previous, audience)
  const valid = !expired && (!draft.file || sources.some((f) => f.id === draft.file))
  const canSend =
    !!draft.text.trim() && valid && !changes.changed && (draft.kind !== 'delivery' || !!draft.file)
  const update = (patch: Partial<Draft>, confirmed?: Recipient[]) => {
    if (expired) return
    setDrafts((prev) => {
      const next = { ...(prev[key]?.draft ?? draft), ...patch }
      const approved =
        to === 'all' ? draftAudience(next, confirmed ?? prev[key]?.audience, audience) : undefined
      return { ...prev, [key]: { destination, draft: next, audience: approved } }
    })
  }
  const sending = useRef(false)
  const options = archived.map(({ id, destination: item, value, saved }) => {
    const r = item.recipient
    const owner = r?.revision
      ? [label(r.agent), r.id, 'v' + r.revision, assignmentTitle(board, r)]
      : [addr(item.to)]
    return {
      value,
      id,
      title: [saved ? '旧草稿' : '原收件人', ...owner, item.quote && '回复 ' + item.quote]
        .filter(Boolean)
        .join(' · '),
    }
  })
  const choose = (value: string) => {
    const index = options.findIndex((option) => option.value === value)
    setDestination(index >= 0 ? archived[index].destination : destinationFor(board, value))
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
      if (quote)
        setDestination((selected) => (selected === destination ? destinationFor(board, to) : selected))
      toast('已送达 · ' + (to === 'all' ? audience.length + ' 位收件人' : originalName))
    }
  }
  const recipients: [string, string][] = [
    ['atlas', '@ Atlas'],
    ...board.tasks.map(
      (t) => [t.id, '@ ' + t.id + ' · ' + addr(t.id) + ' · ' + t.spec.title] as [string, string],
    ),
    ['all', '@ 全体开放成员'],
    ...options.map(({ value, title }) => [value, title] as [string, string]),
  ]
  return (
    <div className="comm-foot">
      {full && (
        <div className="r identities">
          <span className="muted">发件人</span>
          <Face id="me" size={22} />你
          <span className="end muted">
            {expired ? '旧草稿只保留在当前窗口' : 'Enter 发送 · Shift Enter 换行'}
          </span>
        </div>
      )}
      {(expired || original || archived.length > 0) && (
        <div className="r reply-bar">
          {expired ? (
            <>
              <span role="status" className="clip amber">
                {expired} · {originalName}
                {quote && ' · 回复 ' + quote}
                {draft.file && ' · 原附件 ' + draft.file} · 只读
              </span>
              <Hit className="end textbtn" onClick={() => choose(to)}>
                写给 {addr(to)}
                {taskBy(board, to) && ' · ' + to}
              </Hit>
              {(draft.text || draft.file) && (
                <DiscardDraft
                  key={key}
                  name={
                    originalName +
                    (quote ? ' · 回复 ' + quote : ' · 消息') +
                    (draft.file ? ' · 附件 ' + draft.file : '')
                  }
                  discard={() => {
                    setDrafts((old) => {
                      if (old[key]?.draft !== draft) return old
                      const next = { ...old }
                      delete next[key]
                      return next
                    })
                  }}
                />
              )}
            </>
          ) : (
            <>
              {original && (
                <>
                  <Icon name="reply" size={14} />
                  <span className="clip">
                    回复 {originalName} · {original.text}
                  </span>
                  <IB
                    label="退出回复"
                    icon="close"
                    size={13}
                    className="small end"
                    onClick={() => choose(to)}
                  />
                </>
              )}
              {archived.length > 0 && (
                <Hit aria-label="查看旧草稿" className="end textbtn" onClick={() => choose(options[0].value)}>
                  旧草稿 {archived.length}
                </Hit>
              )}
            </>
          )}
        </div>
      )}
      {!expired && (attach === key || draft.file || draft.kind === 'delivery') && (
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
      {changes.changed && (
        <div className="r reply-bar" role="status">
          <span className="amber">
            广播名单已变化 · 新增 {changes.added.length} · 移出 {changes.removed.length}
          </span>
        </div>
      )}
      {!expired && !valid && <small className="amber">原交付已失效，请移除或重新选择附件。</small>}
      <div className="r composer">
        <Select
          label="收件人"
          className="recipient-select"
          value={options.find((item) => item.id === key)?.value ?? to}
          caption={
            expired
              ? '旧 · ' + (recipient?.id ?? to)
              : taskBy(board, to)
                ? '@ ' + to + ' · ' + addr(to)
                : undefined
          }
          items={recipients}
          change={choose}
        />
        <i className="vr" />
        <textarea
          ref={composer}
          aria-label="消息内容"
          className="jinput"
          rows={1}
          disabled={busy}
          readOnly={!!expired}
          value={draft.text}
          maxLength={8000}
          onChange={(e) => update({ text: e.target.value })}
          placeholder={
            expired
              ? '请先选择当前收件人'
              : draft.kind === 'reply'
                ? '填写回复…'
                : '发送消息、提问，或选择交付物…'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        {expired ? (
          <Hit
            className="textbtn"
            disabled={!draft.text}
            onClick={() => {
              composer.current?.focus()
              composer.current?.select()
            }}
          >
            选中文字
          </Hit>
        ) : to === 'all' ? (
          <Broadcast key={key} current={audience} previous={previous} remember={(list) => update({}, list)} />
        ) : quote ? (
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
        {!expired && (
          <IB
            label="添加交付物"
            icon="attach"
            className="small"
            onClick={() => setAttach(attach === key ? undefined : key)}
          />
        )}
        <IB label="发送消息" icon="up" className="primary" disabled={!canSend || busy} onClick={send} />
      </div>
    </div>
  )
}

export function Feed({ full = false }: { full?: boolean }) {
  const {
    board,
    library,
    feedTab,
    setFeedTab,
    filter,
    setFilter,
    addr,
    label,
    openFile,
    go,
    transferJump,
    setTransferJump,
  } = useDesk()
  const playback = useMemo(() => new Set(full ? transfers(board).map((h) => h.id) : []), [board, full])
  useLayoutEffect(() => {
    if (!full || !transferJump) return
    const post = document.getElementById(transferJump.id)
    if (post?.closest('.wideFeed')) {
      post.focus({ preventScroll: true })
      post.scrollIntoView({ block: 'center' })
    }
    setTransferJump(undefined)
  }, [full, transferJump, setTransferJump])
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
              posts.map((m) => <MessageRow key={m.id} m={m} full={full} replayable={playback.has(m.id)} />)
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
