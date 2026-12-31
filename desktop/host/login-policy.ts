import { GitHubIdentity } from './identity'
import { trustedGitHubCli } from './trusted-cli'
declare const BUILD_GITHUB_CLIENT_ID: string
declare const BUILD_GITHUB_EXCHANGE_URL: string

export const loginRequired: boolean = true
const configuredId = process.env.JAGENT_GITHUB_CLIENT_ID
const exchange =
  process.env.JAGENT_GITHUB_EXCHANGE_URL ?? (configuredId ? undefined : BUILD_GITHUB_EXCHANGE_URL)
export const identity = new GitHubIdentity(
  configuredId ?? BUILD_GITHUB_CLIENT_ID,
  trustedGitHubCli,
  fetch,
  undefined,
  Date.now,
  { exchange },
)
