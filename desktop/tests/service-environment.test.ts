import assert from 'node:assert/strict'
import test from 'node:test'
import { serviceEnvironment } from '../host/service-environment.ts'

const parent = {
  Path: '/bin',
  SystemRoot: 'system',
  TEMP: 'temp',
  HOME: 'home',
  LC_ALL: 'en_US.UTF-8',
  DEEPSEEK_API_KEY: 'unused',
  JAGENT_SESSION_TOKEN: 'old',
  JAGENT_TOKEN: 'server',
  JAGENT_OAUTH_SECRET: 'secret',
  jagent_profile_key_other: 'unrelated',
  JAVA_TOOL_OPTIONS: 'untrusted',
  COMPANY_API_KEY: 'another',
  GITHUB_TOKEN: 'session',
}
test('the managed Java host inherits only OS settings and explicitly selected model credentials', () => {
  const granted = { JAGENT_PROFILE_KEY_MAIN: 'selected' }
  const selected = serviceEnvironment(parent, granted)
  assert.deepEqual(selected, {
    Path: '/bin',
    SystemRoot: 'system',
    TEMP: 'temp',
    HOME: 'home',
    LC_ALL: 'en_US.UTF-8',
    ...granted,
  })
  assert(!('DEEPSEEK_API_KEY' in serviceEnvironment(parent, {})))
  assert(!('JAGENT_PROFILE_KEY_MAIN' in parent))
})
test('custom Java integrations can resolve external model variables but never receive internal desktop credentials', () => {
  const external = serviceEnvironment(parent)
  assert.equal(external.COMPANY_API_KEY, 'another')
  for (const key of ['jagent_profile_key_other', 'JAGENT_OAUTH_SECRET', 'JAGENT_TOKEN'])
    assert(!(key in external))
})
