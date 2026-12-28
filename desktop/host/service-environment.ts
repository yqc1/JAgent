// Managed sessions resolve the selected credentials into private per-model variables.
// External configuration files may instead declare their own provider variable names.
export function serviceEnvironment(
  source: NodeJS.ProcessEnv,
  keys?: Record<string, string>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue
    if (keys) {
      if (
        !/^(?:path|pathext|home|userprofile|systemroot|windir|comspec|temp|tmp|tmpdir|systemdrive|homedrive|homepath|localappdata|appdata|programfiles(?:\(x86\))?|programw6432|programdata|lang|lc_\w+|tz|java_home)$/i.test(
          name,
        )
      )
        continue
    } else if (
      /^JAGENT_(?:TOKEN$|OAUTH_SECRET$|GITHUB_CLIENT_SECRET$|PROFILE_KEY_|LOCAL_MODEL_KEY)/i.test(name)
    )
      continue
    env[name] = value
  }
  return { ...env, ...keys }
}
