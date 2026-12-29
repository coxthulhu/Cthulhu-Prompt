import { CircleAlert, CircleCheck, Download, type LucideIcon } from '@lucide/svelte'
import { providerNames, type ProviderId, type ProviderState } from '@shared/runtime/Providers'
import claudeLogo from '@renderer/assets/logos/claude.svg'
import antigravityLogo from '@renderer/assets/logos/google-antigravity.svg'
import openaiLogo from '@renderer/assets/logos/openai.svg'
import type { StatusIndicatorTone } from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'

/** Display identity shared by the settings card and Advanced Options. */
export type LlmProvider = {
  id: ProviderId
  name: string
  cliName: string
  logo: string
  /** Compensates for the different margins in the logo files. */
  logoWidth: number
}

/** Display order shared by the settings page and its sidebar. */
export const llmProviders: LlmProvider[] = [
  { id: 'codex', name: providerNames.codex, cliName: 'Codex CLI', logo: openaiLogo, logoWidth: 54 },
  { id: 'claude', name: providerNames.claude, cliName: 'Claude Code', logo: claudeLogo, logoWidth: 26 },
  { id: 'antigravity', name: providerNames.antigravity, cliName: 'Antigravity CLI', logo: antigravityLogo, logoWidth: 30 }
]

/** Keep the sidebar summary and the card's status indicator in sync. */
export const getProviderStatus = (enabled: boolean, installation?: ProviderState): {
  text: string
  tone?: StatusIndicatorTone
  icon?: LucideIcon
} => {
  if (installation?.stage) return { text: `${installation.stage}…`, icon: Spinner }
  if (!enabled) return { text: 'Disabled' }
  if (!installation) return { text: 'Checking…', icon: Spinner }
  if (!installation.cli) return { text: 'Missing Installation', tone: 'warning', icon: CircleAlert }
  if (installation.account === undefined) return { text: 'Authentication Error', tone: 'danger', icon: CircleAlert }
  if (!installation.account) return { text: 'Login Required', tone: 'warning', icon: CircleAlert }
  if (installation.update) return { text: 'Update Available', tone: 'warning', icon: Download }
  return { text: 'Logged In', tone: 'success', icon: CircleCheck }
}
