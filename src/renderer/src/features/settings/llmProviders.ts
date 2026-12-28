import { CircleAlert, CircleCheck, CircleX, KeyRound, type LucideIcon } from '@lucide/svelte'
import claudeLogo from '@renderer/assets/logos/claude.svg'
import antigravityLogo from '@renderer/assets/logos/google-antigravity.svg'
import openaiLogo from '@renderer/assets/logos/openai.svg'
import type { StatusIndicatorTone } from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'

/** Provider identity and the optional setup details displayed by its settings card. */
export type LlmProvider = {
  id: string
  name: string
  cliName: string
  logo: string
  /** Compensates for the different margins in the logo files. */
  logoWidth: number
  /** Absent until the provider integration is available. */
  setup?: {
    enabled: boolean
    task?: 'checking' | 'installing'
    cli?: { version: string; path: string }
    account?: { email: string; plan: string }
    models?: string[]
    cliError?: string
    accountError?: string
    modelsError?: string
  }
}

/** Display order shared by the settings page and its sidebar. */
export const llmProviders: LlmProvider[] = [
  { id: 'codex', name: 'Codex', cliName: 'Codex CLI', logo: openaiLogo, logoWidth: 54 },
  { id: 'claude', name: 'Claude', cliName: 'Claude Code', logo: claudeLogo, logoWidth: 26 },
  { id: 'antigravity', name: 'Antigravity', cliName: 'Antigravity CLI', logo: antigravityLogo, logoWidth: 30 }
]

/** Keep the sidebar summary and the card's status indicator in sync. */
export const getProviderStatus = ({ setup }: LlmProvider): {
  text: string
  tone?: StatusIndicatorTone
  icon?: LucideIcon
} => {
  if (!setup) return { text: 'Coming soon' }
  if (!setup.enabled) return { text: 'Disabled' }
  if (setup.task) return { text: setup.task === 'checking' ? 'Checking…' : 'Installing…', icon: Spinner }
  if (setup.cliError || setup.accountError || setup.modelsError) {
    return { text: 'Errored', tone: 'danger', icon: CircleX }
  }
  if (!setup.cli) return { text: 'Missing Installation', tone: 'warning', icon: CircleAlert }
  if (!setup.account) return { text: 'Authentication Required', tone: 'warning', icon: KeyRound }
  return { text: 'Ready', tone: 'success', icon: CircleCheck }
}
