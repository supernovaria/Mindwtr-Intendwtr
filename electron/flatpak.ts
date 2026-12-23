// As a Flatpak, Intendwtr runs in a sandbox with config and data folders of its
// own. The person's real ones, where Mindwtr and the desktop keep their files,
// are the ones named here. Which of them it may open is in package.json
// (build.flatpak.finishArgs).

/** The environment as it is outside the sandbox, as far as folders go. */
export function hostEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (!env.FLATPAK_ID) return env;
  return { ...env, XDG_CONFIG_HOME: env.HOST_XDG_CONFIG_HOME, XDG_DATA_HOME: env.HOST_XDG_DATA_HOME };
}

/** What starts the app from outside the sandbox, or null if this isn't a Flatpak. */
export function flatpakCommand(env: NodeJS.ProcessEnv = process.env): string[] | null {
  return env.FLATPAK_ID ? ['flatpak', 'run', env.FLATPAK_ID] : null;
}
