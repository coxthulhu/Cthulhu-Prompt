import { spawn, type SpawnOptionsWithoutStdio } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { app } from 'electron'
import { parseProviderArguments, providerUpdateVariables } from '@shared/domain/settings/ProviderLaunchOptions'
import { providerNames, type ProviderId } from '@shared/runtime/Providers'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { ProviderError } from './ProviderErrors'

/** Both pasted codes and Codex requests go to the process that initiated the sign-in. */
export type ProviderProcess = {
  stdout: Readable
  stderr: Readable
  write: (line: string) => void
  stop: () => void
  exit: Promise<number | null>
}

/** Playwright replaces only the OS call, after applying the provider's launch settings. */
type ProviderExecutor = (path: string, args: string[], options: SpawnOptionsWithoutStdio) => ProviderProcess

/** Execute the managed binary directly, without shell parsing or PATH lookup. */
let execute: ProviderExecutor = (path, args, options) => {
  /** Scope all input and output to the managed child. */
  const child = spawn(path, args, options)
  // A CLI may exit before it accepts the last response.
  child.stdin.on('error', () => child.kill())
  return {
    stdout: child.stdout,
    stderr: child.stderr,
    write: (line) => { child.stdin.write(line + '\n') },
    stop: () => { child.kill() },
    exit: new Promise((resolve) => {
      child.once('error', () => resolve(-1))
      child.once('close', (code) => resolve(child.killed ? null : code))
    })
  }
}

/** Use synthetic CLI responses for Playwright's downloaded fixture files. */
export function setProviderExecutor(executor: ProviderExecutor): void {
  execute = executor
}

/** Apply saved options by default and keep updates under Cthulhu Prompt's control on every launch. */
export function launchProvider(
  id: ProviderId, path: string, args: string[],
  { includeAdvancedOptions = true, suppressBrowser, ...options }: {
    includeAdvancedOptions?: boolean; suppressBrowser?: boolean; timeout?: number; signal?: AbortSignal
  } = {}
) {
  /** Replace Windows variables case-insensitively without changing the app's environment. */
  const env = new Map(Object.entries(process.env).map((entry) => [entry[0].toUpperCase(), entry]))
  if (includeAdvancedOptions) {
    /** Only validated settings reach the committed store. */
    const { launchArguments, environment } = getRequiredSystemSettingsEntry().committed.providerLaunchOptions[id]
    const saved = parseProviderArguments(launchArguments)!
    // Keep a single output format for agy model discovery, preserving the user's other arguments.
    if (id === 'antigravity' && args.includes('--output-format')) {
      for (let i = saved.length - 1; i >= 0; i--) {
        if (/^--?output-format(?:=|$)/.test(saved[i])) saved.splice(i, saved[i].includes('=') ? 1 : 2)
      }
    }
    args = [...saved, ...args]
    for (const { name, value } of environment) env.set(name.toUpperCase(), [name, value])
  }
  if (id === 'codex') {
    args = ['-c', 'check_for_update_on_startup=false', ...args]
  } else {
    /** Apply the managed variable last, including when Windows already defines it. */
    const { name, value } = providerUpdateVariables[id]
    env.set(name, [name, value])
  }
  // T3 Code's Windows Claude login prints its paste-back link with BROWSER=true.
  if (suppressBrowser) env.set('BROWSER', ['BROWSER', 'true'])
  return {
    ...execute(path, args, { ...options, env: Object.fromEntries(env.values()), windowsHide: true }),
    /** Check effective Windows overrides without returning a credential to callers. */
    hasVariable: (name: string, value?: string) => value === undefined
      ? !!env.get(name)?.[1]?.trim() : env.get(name)?.[1]?.toLowerCase() === value
  }
}

/** Collect short noninteractive results, retaining the signed-out exit code for account checks. */
export async function runProvider(...args: Parameters<typeof launchProvider>) {
  /** Verification and account reads share the same process boundary as interactive login. */
  const child = launchProvider(...args)
  /** Wait for all output even when Windows reports process exit first. */
  const [stdout, stderr, code] = await Promise.all([text(child.stdout), text(child.stderr), child.exit])
  return { stdout, stderr, code, hasVariable: child.hasVariable }
}

/** Account and model requests share the same short-lived Codex app-server handshake. */
export function launchCodex(path: string, timeout?: number) {
  /** No thread or inference session is created. */
  const child = launchProvider('codex', path, ['app-server'], { timeout })
  child.stderr.resume()
  /** Subscribe before writing so even an immediate response reaches the caller. */
  const messages = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  /** Write one JSON-RPC message per line. */
  const send = (method: string, id?: number, params?: object) => child.write(JSON.stringify({ method, id, params }))
  send('initialize', 1, { clientInfo: { name: 'cthulhu_prompt', title: 'Cthulhu Prompt', version: app.getVersion() } })
  return { ...child, messages, send }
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
  const { stdout, code } = await runProvider(id, path, ['--version'], { signal, timeout: 30000, includeAdvancedOptions: false })
  if (code !== 0) throw new ProviderError(code === null
    ? `${name} took too long to start. Try again.` : `The downloaded ${name} executable could not start.`)
  /** Compare the entire version so a different patch or prerelease cannot pass. */
  const actual = versionPatterns[id].exec(stdout.trim())?.[1]
  if (!actual) throw new ProviderError(`Could not determine the downloaded ${name} version.`)
  if (actual !== version) {
    throw new ProviderError(`Expected ${name} v${version}, but the downloaded executable reported v${actual}.`)
  }
}
