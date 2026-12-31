/** Provider names also identify the private Windows installation directories. */
export const providerNames = { codex: 'Codex', claude: 'Claude', antigravity: 'Antigravity' } as const

/** Only these providers have managed Windows releases. */
export type ProviderId = keyof typeof providerNames

/** Shared iteration order for discovery and preference validation. */
export const providerIds = Object.keys(providerNames) as ProviderId[]

/** A completed installation always points at a specific version's executable. */
export type InstalledCli = { version: string; path: string }

/** Only display metadata leaves the CLI. An external credential cannot be removed by logging out. */
export type ProviderAccount = { name?: string; plan?: string; logoutDisabled?: string }

/** Keep the CLI's actual identifier for the tooltip beside its friendly name. */
export type ProviderModel = { id: string; name: string }

/** The active dialog never includes the user's pasted response. */
export type ProviderLogin = {
  phase: 'method' | 'starting' | 'waiting' | 'verifying'
  url?: string
  error?: string
}

/** Main publishes the current operation and the last successfully activated version together. */
export type ProviderState = {
  cli?: InstalledCli
  update?: string
  stage?: 'Checking' | 'Downloading' | 'Verifying' | 'Extracting' | 'Installing' | 'Uninstalling'
    | 'Checking Account' | 'Logging In' | 'Logging Out'
  /** Null means the CLI confirmed it is signed out. Undefined means no reliable result yet. */
  account?: ProviderAccount | null
  authError?: string
  /** Only a successful discovery has a count, including an empty list. */
  models?: ProviderModel[]
  modelError?: string
  /** The rows finish independently while the provider stays busy. */
  refreshing?: { cli: boolean; account: boolean; models: boolean }
  login?: ProviderLogin
  transferred?: number
  total?: number
  error?: string
}

/** Complete snapshot for settings navigation and renderer reloads. */
export type ProviderStates = Record<ProviderId, ProviderState>

/** Install always resolves the latest release, including when updating an existing CLI. */
export const providerActions = [
  'refresh', 'install', 'installAndLogin', 'cancel', 'uninstall', 'checkAccount', 'login', 'submit', 'logout'
] as const

/** Renderer commands never select an executable or a browser destination. */
export type ProviderAction = (typeof providerActions)[number]

/** The settings card and sidebar observe the same main-process operations. */
export type ProvidersApi = {
  getState: () => Promise<ProviderStates>
  onChange: (callback: (states: ProviderStates) => void) => () => void
  run: (id: ProviderId, action: ProviderAction, response?: string) => Promise<void>
}
