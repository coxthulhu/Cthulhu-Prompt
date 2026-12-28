import type { ProviderId } from '@shared/runtime/Providers'

/** Keep the original argument text and variable order when reopening Advanced Options. */
export type ProviderLaunchOptions = {
  launchArguments: string
  environment: { name: string; value: string }[]
}

/** The launcher owns these update controls even when custom settings are excluded. */
export const providerUpdateVariables = {
  claude: { name: 'DISABLE_AUTOUPDATER', value: '1' },
  antigravity: { name: 'AGY_CLI_DISABLE_AUTO_UPDATE', value: 'true' }
}

/** Split unquoted whitespace without interpreting shell syntax or expanding variables. */
export function parseProviderArguments(input: string): string[] | null {
  /** Completed arguments, including explicitly quoted empty strings. */
  const args: string[] = []
  /** An absent argument distinguishes whitespace from an empty quoted value. */
  let current: string | undefined
  /** Whitespace inside a pair of double quotes belongs to the argument. */
  let quoted = false
  // Only backslashes immediately before a quote have special meaning on Windows.
  for (const token of input.match(/\\*"|\\+|\s+|[^\s"\\]+/g) ?? []) {
    if (token.endsWith('"')) {
      /** Each pair yields one backslash and an odd final backslash escapes the quote. */
      const slashes = token.length - 1
      current = (current ?? '') + '\\'.repeat(Math.floor(slashes / 2))
      if (slashes % 2) current += '"'
      else quoted = !quoted
    } else if (!quoted && !token.trim()) {
      if (current !== undefined) args.push(current)
      current = undefined
    } else {
      current = (current ?? '') + token
    }
  }
  if (current !== undefined) args.push(current)
  return quoted ? null : args
}

/** Apply the same validation in the dialog, in main and when loading a profile. */
export function providerLaunchError(id: ProviderId, options: ProviderLaunchOptions): string | null {
  /** Inspect individual arguments so quoting cannot conceal an update override. */
  const args = parseProviderArguments(options.launchArguments)
  if (!args) return 'Close the double quote in Launch Arguments.'
  if (id === 'codex' && args.some((arg) => /^(?:-c=?|--config=)?\s*check_for_update_on_startup\s*=/i.test(arg))) {
    return 'Cthulhu Prompt manages check_for_update_on_startup for Codex.'
  }
  /** Windows treats differently cased names as the same variable. */
  const names = new Set<string>()
  for (const { name } of options.environment) {
    if (!name) return 'Enter a name for each environment variable.'
    if (name.includes('=')) return 'Variable names cannot contain =.'
    /** Match both existing rows and managed controls without changing the saved spelling. */
    const key = name.toUpperCase()
    if (names.has(key)) return 'Variable names must be unique.'
    if (id !== 'codex' && key === providerUpdateVariables[id].name) {
      return 'Cthulhu Prompt manages ' + key + ' automatically.'
    }
    names.add(key)
  }
  return null
}

/** Validate the exact persisted shape before reading user-supplied command fields. */
export function isProviderLaunchOptions(id: ProviderId, value: unknown): value is ProviderLaunchOptions {
  /** Untrusted settings received from SQLite or IPC. */
  const options = value as ProviderLaunchOptions
  return !!options && typeof options === 'object' && !Array.isArray(options) && Object.keys(options).length === 2 &&
    typeof options.launchArguments === 'string' && !options.launchArguments.includes('\0') &&
    Array.isArray(options.environment) && options.environment.every((row) =>
      row && typeof row === 'object' && !Array.isArray(row) && Object.keys(row).length === 2 &&
      typeof row.name === 'string' && row.name.trim() === row.name && !row.name.includes('\0') &&
      typeof row.value === 'string' && !row.value.includes('\0')
    ) && !providerLaunchError(id, options)
}
