/** Provider names also identify the private Windows installation directories. */
export const providerNames = { codex: 'Codex', claude: 'Claude', antigravity: 'Antigravity' } as const

/** Only these providers have managed Windows releases. */
export type ProviderId = keyof typeof providerNames

/** Shared iteration order for discovery and preference validation. */
export const providerIds = Object.keys(providerNames) as ProviderId[]

/** A completed installation always points at a specific version's executable. */
export type InstalledCli = { version: string; path: string }

/** Main publishes the current operation and the last successfully activated version together. */
export type ProviderState = {
  cli?: InstalledCli
  update?: string
  stage?: 'Checking' | 'Downloading' | 'Verifying' | 'Extracting' | 'Installing' | 'Uninstalling'
  transferred?: number
  total?: number
  error?: string
}

/** Complete snapshot for settings navigation and renderer reloads. */
export type ProviderStates = Record<ProviderId, ProviderState>

/** Install always resolves the latest release, including when updating an existing CLI. */
export const providerActions = ['refresh', 'install', 'cancel', 'uninstall'] as const

/** Renderer commands never supply a path, URL or version. */
export type ProviderAction = (typeof providerActions)[number]

/** The settings card and sidebar observe the same main-process operations. */
export type ProvidersApi = {
  getState: () => Promise<ProviderStates>
  onChange: (callback: (states: ProviderStates) => void) => () => void
  run: (id: ProviderId, action: ProviderAction) => Promise<void>
}
