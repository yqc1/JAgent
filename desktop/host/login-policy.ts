import { GitHubIdentity } from './identity'
declare const BUILD_GITHUB_CLIENT_ID: string

export const loginRequired: boolean = true
export const identity = new GitHubIdentity(process.env.JAGENT_GITHUB_CLIENT_ID ?? BUILD_GITHUB_CLIENT_ID)
