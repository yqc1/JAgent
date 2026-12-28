import { useEffect, useState } from 'react'
import type { LocalKind, Picks } from '../shared/local'
import { api, useDesk } from './controller'
import { Button, Check, IB, Icon, Modal, Notice, Pill, errorText } from './ui'

const kinds: [LocalKind, string, string, string, string][] = [
  ['files', '工作目录', '文件工具的工作范围，也是终端的启动目录', 'folder', '选择目录'],
  ['skills', '技能目录', '选择包含各个 SKILL.md 子目录的文件夹', 'bolt', '选择技能'],
  ['mcp', 'MCP 服务', '支持本机 stdio 服务的 JSON 配置', 'tool', '选择配置'],
]

function shellName(id: string) {
  return id === 'bash' ? 'Bash' : 'PowerShell'
}

export function LocalTasks() {
  const { setModal, modal, chatDrafts, runtime, switchFolder, working, library, modelName } = useDesk()
  const folder = runtime.workspace
  const chatKey = modal?.kind === 'local' && modal.chatKey
  const note = chatKey ? chatDrafts.get(chatKey) : undefined
  const canCarry = !!note?.text.trim() && !note.localOnly
  const [carry, setCarry] = useState(false)
  const connected = (next: typeof runtime) => switchFolder(next, canCarry && carry ? note : undefined)
  const active = runtime.localTasks
  const [picks, setPicks] = useState<Picks>({})
  const [write, setWrite] = useState(active?.write ?? true)
  const [terminal, setTerminal] = useState(active ? !!active.terminal : true)
  const [practice, setPractice] = useState(false)
  const [practiceRoles, includeRoles] = useState(false)
  const [changing, setChanging] = useState(!active)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const model = library.roles.find((r) => r.id === 'assistant')?.models[0]
  useEffect(() => () => api.clearLocal(), [])
  const close = () => {
    if (!busy) setModal(null)
  }
  async function act(action: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  function choose(kind: LocalKind | 'example') {
    void act(async () => {
      const next = await api.pickLocal(kind)
      if (!next) return
      setPractice(kind === 'example')
      includeRoles(false)
      if (kind === 'example') {
        setPicks(next)
        setWrite(false)
        setTerminal(false)
      } else {
        setPicks((prev) => ({ ...prev, ...next }))
        // Keep any restrictions the user selected, including a read-only exercise.
      }
    })
  }
  function enter() {
    const { files, skills, mcp } = picks
    if (!files) return
    void act(async () =>
      connected(
        await api.openLocal({
          files: files.id,
          skills: skills?.id,
          mcp: mcp?.id,
          write,
          terminal: write && terminal,
          practiceRoles: practice && practiceRoles,
        }),
      ),
    )
  }
  return (
    <Modal
      title="本地任务"
      icon="folder"
      close={close}
      className="local-tasks"
      footer={
        <>
          {active && (
            <Button
              className="ghost"
              disabled={busy || working}
              onClick={() => void act(async () => connected(await api.openLocal(null)))}
            >
              返回个人工作区
            </Button>
          )}
          <span className="grow" />
          <Button className="ghost" disabled={busy} onClick={close}>
            {changing ? '取消' : '完成'}
          </Button>
          {changing ? (
            <Button
              icon="right"
              className="primary"
              disabled={!picks.files || working || busy}
              onClick={enter}
            >
              {busy ? '请稍候…' : '进入工作区'}
            </Button>
          ) : (
            <Button
              icon="folder"
              className="primary"
              disabled={busy || working}
              onClick={() => setChanging(true)}
            >
              切换目录
            </Button>
          )}
        </>
      }
    >
      <div className="jbody stack gap20">
        {!active && folder && (
          <div className="local-default stack gap10">
            <div className="split">
              <div className="r gap8">
                <Icon name="folder" />
                <b>当前目录 · {folder.name}</b>
              </div>
              <Button className="small ghost" disabled={busy} onClick={() => void act(() => api.showLocal())}>
                打开文件夹
              </Button>
            </div>
            <small className="local-path">{folder.path}</small>
            <small>
              主 Agent 和员工可读写文件{folder.git ? '、查 Git 记录' : ''}
              {folder.shells.length ? '、申请运行 ' + folder.shells.map(shellName).join(' 和 ') : ''}
              。写入和命令需逐次确认。
            </small>
          </div>
        )}
        {canCarry && (
          <div className="stack gap4">
            <Check label="带上当前草稿" checked={carry} disabled={busy} change={setCarry}>
              带上当前草稿
            </Check>
            <small>复制到新会话，保留原草稿，不携带历史记录或自动发送。</small>
          </div>
        )}
        {active && !changing ? (
          <>
            <div className="split">
              <div className="stack gap4 grow">
                <h2 className="clip">{runtime.name}</h2>
                <small className="local-path">{active.path}</small>
              </div>
              <Button
                className="tonal"
                icon="folder"
                disabled={busy}
                onClick={() => void act(() => api.showLocal())}
              >
                打开文件夹
              </Button>
            </div>
            <div className="local-summary stack gap12">
              <div className="split">
                <b>文件权限</b>
                <Pill tone={active.write ? 'amber' : 'green'} icon="shield">
                  {active.write ? '逐次确认修改' : '只读'}
                </Pill>
              </div>
              <div className="split">
                <b>本地工具</b>
                <small>
                  文件检索{folder?.git ? (folder.repository ? ' · Git 提交' : ' · Git 未检测到仓库') : ''}
                  {folder?.shells.map((s) => ' · ' + shellName(s))}
                </small>
              </div>
              <div className="split">
                <b>技能目录</b>
                <small className="local-path">{active.skills || '未连接'}</small>
              </div>
              <div className="split">
                <b>MCP 服务</b>
                <small className="local-path">{active.servers.join('、') || '未连接'}</small>
              </div>
            </div>
            {active.practiceRoles && (
              <small>本次练习已启用资料核对、文稿整理两个角色。仅在任务板手动分工时使用。</small>
            )}
            <small>离开后释放当前目录和 MCP 服务。使用相同的目录与权限重新进入，可找回任务板和会话。</small>
          </>
        ) : (
          <>
            <div className="split">
              <div className="stack tight grow">
                <h2>选择工作范围</h2>
                <small>技能和 MCP 按需添加。只有本次连接可以使用。</small>
              </div>
              <Button icon="blocks" className="tonal" disabled={busy} onClick={() => choose('example')}>
                载入练习示例
              </Button>
            </div>
            <div className="local-rows">
              {kinds.map(([id, label, hint, icon, button]) => {
                const item = picks[id]
                return (
                  <div key={id} className="r gap12 local-row">
                    <span
                      className={'square ' + (id === 'files' ? 'blue' : id === 'skills' ? 'purple' : 'green')}
                    >
                      <Icon name={icon} />
                    </span>
                    <div className="stack tight grow">
                      <b className="clip">
                        {label}
                        {item && id === 'mcp' ? ' · ' + item.name : ''}
                      </b>
                      <small title={item?.detail} className={item ? 'local-path' : ''}>
                        {item?.detail || hint}
                      </small>
                    </div>
                    {item && id !== 'files' && (
                      <IB
                        className="small"
                        label={'移除' + label}
                        icon="close"
                        disabled={busy}
                        onClick={() => {
                          setPicks({ ...picks, [id]: undefined })
                          setError('')
                        }}
                      />
                    )}
                    <Button className="ghost small" disabled={busy} onClick={() => choose(id)}>
                      {button}
                    </Button>
                  </div>
                )
              })}
            </div>
            <div className="stack gap6">
              <Check
                label="允许申请修改文件"
                checked={!!picks.files && write}
                disabled={busy || !picks.files}
                change={(value) => {
                  setWrite(value)
                  if (!value) setTerminal(false)
                }}
              >
                允许申请修改文件
              </Check>
              <Check
                label="允许申请运行终端命令"
                checked={!!picks.files && write && terminal}
                disabled={busy || !write || !picks.files}
                change={setTerminal}
              >
                允许申请运行终端命令
              </Check>
              <small>
                {!picks.files
                  ? '选择目录后可调整权限。'
                  : write
                    ? '新建、编辑、命令和 MCP 调用均需逐次确认。'
                    : '文件只读，终端关闭。'}
                {picks.files && write && terminal ? '终端使用当前系统账号，可访问目录外的文件或联网。' : ''}
              </small>
              {practice && (
                <>
                  <Check label="加入练习角色" checked={practiceRoles} disabled={busy} change={includeRoles}>
                    加入练习角色
                  </Check>
                  <small>只在练习任务板添加「资料核对」和「文稿整理」。日常会话仍由主 Agent 负责。</small>
                </>
              )}
            </div>
            <Notice title={'当前模型 · ' + (model ? modelName(model) : runtime.name)} icon="shield">
              读取的内容可能发送至所选模型。{picks.mcp ? '进入后会启动本机 MCP 程序，请确认来源可信。' : ''}
              切换后可回到原工作区继续编辑会话草稿，退出应用后草稿清空。
            </Notice>
          </>
        )}

        {(error || working) && (
          <small role="alert" className={error ? 'red' : 'amber'}>
            {error || '请先结束运行或处理待审批任务。'}
          </small>
        )}
      </div>
    </Modal>
  )
}
