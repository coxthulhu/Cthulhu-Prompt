import { resolve } from 'node:path'
import process from 'node:process'
import spawn from 'cross-spawn'

/** Resolve commands and relative file paths from the checkout in either shell. */
export const repoRoot = resolve(import.meta.dirname, '..')

/** Let Windows Node handle npm.cmd and code.cmd so both shells get the same argument quoting. */
export function runWindows(command, ...args) {
  /** Stream output directly to the agent, even when WSL starts a Windows process. */
  const options = { cwd: repoRoot, stdio: 'inherit' }
  /** WSL hands the argument list to this same module under Windows Node. */
  const result = process.platform === 'win32'
    ? spawn.sync(command, args, options)
    : spawn.sync('node.exe', ['scripts/runWindows.mjs', command, ...args], options)

  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

/** Forward test files, filters and runner options past npm's own argument parser. */
export function runTests(script) {
  runWindows('npm', 'run', script, '--', ...process.argv.slice(2))
}

// Only the Windows process started by WSL receives the command as script arguments.
if (process.argv[1] === import.meta.filename) runWindows(...process.argv.slice(2))
