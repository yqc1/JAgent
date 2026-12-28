import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalChoices, localManifest, parseServers } from '../host/local-access.ts'

test('stdio manifests allow just the local program and argument vector', () => {
  const command = ['java', '-jar', 'some path/app.jar']
  assert.deepEqual(parseServers(JSON.stringify({ mcp: { docs: command } })).docs, command)
  assert.deepEqual(
    parseServers(
      JSON.stringify({ mcpServers: { docs: { command: 'java', args: command.slice(1), type: 'stdio' } } }),
    ).docs,
    command,
  )
  for (const bad of [
    '{}',
    'null',
    '{"mcp":{"__proto__":["program"]}}',
    '{"mcp":{"x":[]}}',
    '{"mcp":{"x":[""]}}',
    '{"mcp":{"a":["program"]},"models":{}}',
    '{"mcpServers":{"a":{"command":"java","env":{}}}}',
    '{"mcpServers":{"a":{"url":"http://localhost"}}}',
    '{"mcpServers":{"a":{"command":"java","args":[2]}}}',
    '{"mcp":{"a":["java","line\\nbreak"]}}',
  ])
    assert.throws(() => parseServers(bad))
})

test('only live picker grants work, with separate data, skills, configuration and approval scopes', async (t) => {
  const parent = realpathSync(tmpdir())
  const temp = mkdtempSync(join(parent, 'jagent-access-'))
  t.after(() => {
    if (realpathSync(temp) === temp && temp.startsWith(join(parent, 'jagent-access-')))
      rmSync(temp, { recursive: true, force: true })
  })
  const folder = (name: string) => {
    const dir = join(temp, name)
    mkdirSync(dir, { recursive: true })
    return dir
  }
  const app = folder('user/state'),
    working = folder('work'),
    skillDir = folder('skills')
  const picker = new LocalChoices(app, join(temp, 'user'))
  const yes = async () => true
  await assert.rejects(picker.choose('files', app))
  await assert.rejects(picker.choose('files', temp))
  const files = (await picker.choose('files', working)).files!
  const invalid = (await picker.choose('skills', folder('work/internal'))).skills!
  await assert.rejects(picker.authorize({ files: files.id, skills: invalid.id, write: true }, yes), /独立/)
  const skills = (await picker.choose('skills', skillDir)).skills!
  await assert.rejects(picker.authorize({ files: working, write: false }, yes), /失效/)
  await assert.rejects(picker.authorize({ files: files.id, skills: files.id, write: false }, yes), /失效/)
  const request = { files: files.id, skills: skills.id, write: false }
  const original = await picker.authorize(request, yes)
  await assert.rejects(picker.authorize({ ...request, practiceRoles: true }, yes), /仅限/)
  const changed = await picker.authorize({ ...request, write: true }, yes)
  assert.notEqual(changed.namespace, original.namespace)
  await assert.rejects(picker.authorize({ ...request, terminal: true }, yes), /只读/)
  const shell = await picker.authorize({ ...request, write: true, terminal: true }, yes)
  assert.notEqual(changed.namespace, shell.namespace)
  assert(shell.summary.terminal && !changed.summary.terminal)
  const readonly = localManifest(original, 'model', ['model'])
  assert(!readonly.agents.assistant.tools.includes('edit_file'))
  assert.deepEqual(Object.keys(readonly.agents), ['assistant'])
  const manifest = join(temp, 'server.json')
  writeFileSync(manifest, JSON.stringify({ mcp: { travel: ['java', '-jar', 'checked.jar'] } }))
  const server = (await picker.choose('mcp', manifest)).mcp!
  writeFileSync(manifest, JSON.stringify({ mcp: { changed: ['other'] } }))
  const useServer = { ...request, write: true, mcp: server.id }
  await assert.rejects(
    picker.authorize(useServer, async () => false),
    /已取消/,
  )
  const granted = await picker.authorize(useServer, async (cmd, dir) => {
    assert.equal(dir, working)
    assert.deepEqual(cmd.travel, ['java', '-jar', 'checked.jar'])
    return true
  })
  const { agents } = localManifest(granted, 'model', ['model'])
  assert.deepEqual(agents.assistant.mcpServers, ['travel'])
  assert.deepEqual(Object.keys(agents), ['assistant'])
  assert(agents.assistant.tools.includes('write_file'))
  assert(agents.assistant.skills)
  assert.notEqual(granted.namespace, changed.namespace)
  picker.reset()
  await assert.rejects(picker.authorize(useServer, yes), /失效/)
})
