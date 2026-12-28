import { execFile, type ExecFileOptionsWithStringEncoding } from 'node:child_process'
import { promisify } from 'node:util'
import { providerNames, type ProviderId } from '@shared/runtime/Providers'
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

/** Keep updates under Cthulhu Prompt's control for every managed CLI invocation. */
export function launchProvider(
  id: ProviderId, path: string, args: string[], options: { timeout?: number; signal?: AbortSignal } = {}
) {
  /** Only the child process receives the vendor's update override. */
  const env = { ...process.env }
  if (id === 'codex') args = ['-c', 'check_for_update_on_startup=false', ...args]
  if (id === 'claude') env.DISABLE_AUTOUPDATER = '1'
  if (id === 'antigravity') env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true'
  return execute(path, args, { ...options, env, windowsHide: true })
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
  /** execFile rejects startup failures, nonzero exits and timeouts. */
  const { stdout } = await launchProvider(id, path, ['--version'], { signal, timeout: 30000 })
  /** Compare the entire version so a different patch or prerelease cannot pass. */
  const actual = versionPatterns[id].exec(stdout.trim())?.[1]
  if (!actual) throw new ProviderError(`Could not determine the downloaded ${name} version.`)
  if (actual !== version) {
    throw new ProviderError(`Expected ${name} v${version}, but the downloaded executable reported v${actual}.`)
  }
}
