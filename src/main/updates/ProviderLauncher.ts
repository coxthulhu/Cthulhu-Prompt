import { execFile, type ExecFileOptionsWithStringEncoding } from 'node:child_process'
import { promisify } from 'node:util'
import { parseProviderArguments, providerUpdateVariables } from '@shared/domain/settings/ProviderLaunchOptions'
import { providerNames, type ProviderId } from '@shared/runtime/Providers'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { ProviderError } from './ProviderErrors'

/** Playwright replaces only the OS call, after applying the provider's launch settings. */
type ProviderExecutor = (
  path: string, args: string[], options: ExecFileOptionsWithStringEncoding
) => Promise<{ stdout: string }>

/** Execute the managed binary directly, without shell parsing or PATH lookup. */
let execute: ProviderExecutor = promisify(execFile)

/** Use synthetic CLI responses for Playwright's downloaded fixture files. */
export function setProviderExecutor(executor: ProviderExecutor): void {
  execute = executor
}

/** Apply saved options by default and keep updates under Cthulhu Prompt's control on every launch. */
export function launchProvider(
  id: ProviderId, path: string, args: string[],
  { includeAdvancedOptions = true, ...options }: { includeAdvancedOptions?: boolean; timeout?: number; signal?: AbortSignal } = {}
) {
  /** Replace Windows variables case-insensitively without changing the app's environment. */
  const env = new Map(Object.entries(process.env).map((entry) => [entry[0].toUpperCase(), entry]))
  if (includeAdvancedOptions) {
    /** Only validated settings reach the committed store. */
    const { launchArguments, environment } = getRequiredSystemSettingsEntry().committed.providerLaunchOptions[id]
    args = [...parseProviderArguments(launchArguments)!, ...args]
    for (const { name, value } of environment) env.set(name.toUpperCase(), [name, value])
  }
  if (id === 'codex') {
    args = ['-c', 'check_for_update_on_startup=false', ...args]
  } else {
    /** Apply the managed variable last, including when Windows already defines it. */
    const { name, value } = providerUpdateVariables[id]
    env.set(name, [name, value])
  }
  return execute(path, args, { ...options, env: Object.fromEntries(env.values()), windowsHide: true })
}

/** Each CLI labels its version differently. Only accept a complete version response. */
const versionPatterns = {
  codex: /^codex-cli (\d+\.\d+\.\d+)$/,
  claude: /^(\d+\.\d+\.\d+) \(Claude Code\)$/,
  antigravity: /^(?:v|agy_acp_server_)?(\d+\.\d+\.\d+)$/
}

/** A zero exit and the exact release number are both required before activation. */
export async function verifyProvider(id: ProviderId, path: string, version: string, signal: AbortSignal): Promise<void> {
  /** Use the display name in errors without exposing the CLI's raw output. */
  const name = providerNames[id]
  /** Verify every new download independently of custom arguments and environment variables. */
  const { stdout } = await launchProvider(id, path, ['--version'], { signal, timeout: 30000, includeAdvancedOptions: false })
  /** Compare the entire version so a different patch or prerelease cannot pass. */
  const actual = versionPatterns[id].exec(stdout.trim())?.[1]
  if (!actual) throw new ProviderError(`Could not determine the downloaded ${name} version.`)
  if (actual !== version) {
    throw new ProviderError(`Expected ${name} v${version}, but the downloaded executable reported v${actual}.`)
  }
}
