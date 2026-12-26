import type { ApiMethods, Catalog, JAgentClient, ReworkPlan, View } from '@jagent/vue'
import data from './recording.gen.json?raw'

type Clip = { impact: ReworkPlan; rerun: View; approved: View }
type Branch = { report: View; approved: View; rework: Record<string, Clip> }
type Recording = { waiting: View; branches: Branch[] }
const recording: Recording = JSON.parse(data)
const roles = ['Itinerary agent', 'Expense agent', 'Finance reviewer']
const titles = ['Itinerary', 'Expenses', 'Summary']
const projects = ['P-204 · Qinglan', 'P-317 · Yunfan']
const evidence = [
  'Charge the Chengdu workshop trip to the Qinglan delivery budget (P-204).',
  'Yunfan (P-317) is organizing the workshop. Lodging will be reimbursed at cost.',
]
const instructions = [
  'Read the trip request and return the assigned budget with its source.',
  'Read the training notice and verify the project that organized the event.',
  'Compare the two documents. If they disagree, ask the owner for a project code.',
]
function translate(view: View, en: boolean): View {
  const copy = structuredClone(view)
  if (!en) return copy
  const b = copy.board
  const review = copy.projections!.review!
  const project = (original: string) =>
    !original ? '' : original.startsWith('P-204') ? projects[0] : projects[1]
  review.project = project(review.project)
  review.sources.forEach((s, i) => {
    s.project = projects[i]
    s.source = ['Trip request', 'Event notice'][i]
    s.excerpt = evidence[i]
  })
  b.title = 'Chengdu workshop'
  b.tasks.forEach((t, i) => {
    t.spec.title = titles[i]
    t.spec.goal = instructions[i]
    t.spec.prompt = 'Read only the approved records. Hand off the evidence to the team.'
  })
  for (const post of b.messages) {
    if (post.kind === 'question') post.text = 'Which project covers the stay?'
    else if (post.kind === 'reply') post.text = project(post.text)
    else if (post.kind === 'return') post.text = 'Recheck the source document and the project.'
    else if (post.kind === 'pass') post.text = 'Accepted by the reviewer.'
    else if (post.from.id === 'T-01') post.text = 'The trip request names Qinglan · CX-308'
    else if (post.from.id === 'T-02') post.text = 'The workshop notice names Yunfan · PX-076'
    else post.text = 'The owner confirmed the project. The report is ready for review.'
  }
  return copy
}

/** A finite read-only replay. No HTTP fallback, model endpoint, credentials or customer inputs. */
export function createReplay(en: boolean): JAgentClient {
  let current = translate(recording.waiting, en)
  let branch: Branch | undefined
  let replay: Clip | undefined
  const catalog: Catalog = {
    boards: [],
    library: {
      tools: [],
      skills: [],
      contexts: {},
      roles: current.board.tasks.map((task, i) => ({
        id: task.spec.agent,
        label: en ? roles[i] : ['行程核对员', '费用复核员', '财务汇总员'][i],
        avatar: '',
        specialty: '',
        prompt: '',
        models: [],
        tools: [],
        skills: [],
        defaultTools: [],
        defaultSkills: [],
      })),
    },
  }
  async function call(method: keyof ApiMethods, raw?: unknown) {
    if (method === 'boards') return catalog
    if (method === 'board') return current
    if (method === 'impact' && branch && !replay) {
      const id = (raw as ApiMethods['impact'][0]).task
      const impact = structuredClone(branch.rework[id].impact)
      for (const item of [...impact.rerun, ...impact.retained]) {
        item.title = current.board.tasks.find((t) => t.id === item.task)!.spec.title
      }
      return impact
    }
    if (method === 'command') {
      const cmd = raw as ApiMethods['command'][0]
      if (cmd.expectedVersion !== current.board.version) throw Error('Stale replay')
      const last = current.board.tasks.at(-1)!
      if (cmd.type === 'post' && cmd.input.kind === 'reply' && last.status === 'waiting') {
        const input = cmd.input
        const choice = current.projections!.review!.sources.findIndex((s) => s.project === input.text)
        if (choice < 0) throw Error('Invalid decision')
        branch = recording.branches[choice]
        current = translate(branch.report, en)
      } else if (cmd.type === 'rework' && branch && !replay && last.status === 'review') {
        replay = branch.rework[cmd.input.task]
        current = translate(replay.rerun, en)
      } else if (
        cmd.type === 'review' &&
        branch &&
        last.status === 'review' &&
        cmd.input.file === last.output
      ) {
        current = translate((replay ?? branch).approved, en)
      } else throw Error('Action unavailable for this recording')
      return current
    }
    throw Error('Method unavailable in replay')
  }
  return { call: call as JAgentClient['call'], watch: () => () => {} }
}
