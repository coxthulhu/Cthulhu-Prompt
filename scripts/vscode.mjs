import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { repoRoot, runWindows } from './runWindows.mjs'

/** Show the supported forms when a location or diff is incomplete. */
function usage(message = '') {
  if (message) process.stderr.write(`${message}\n`)
  process.stderr.write('Usage: node scripts/vscode.mjs [path [line [column]]]\n')
  process.stderr.write('       node scripts/vscode.mjs --diff left-path right-path\n')
  process.exit(2)
}

/** Check the target in the caller's filesystem before passing its Windows path to VS Code. */
function resolveTarget(path) {
  /** Absolute path in the shell that launched this script. */
  const target = resolve(repoRoot, path)
  if (!existsSync(target)) {
    process.stderr.write(`VS Code target does not exist: ${target}\n`)
    process.exit(1)
  }
  if (process.platform === 'win32') return target
  return execFileSync('wslpath', ['-w', target], { encoding: 'utf8' }).trimEnd()
}

/** The first argument selects a file, the repository, or a two-file diff. */
const [target = repoRoot, ...args] = process.argv.slice(2)
if (args.length > 2) usage()

if (target === '--diff') {
  if (args.length !== 2) usage()
  runWindows('code', '--reuse-window', '--diff', ...args.map(resolveTarget))
} else {
  /** Optional one-based editor position following the file path. */
  const [line, column] = args
  if (line && !/^[1-9]\d*$/.test(line)) usage('Line must be a positive integer.')
  if (column && !/^[1-9]\d*$/.test(column)) usage('Column must be a positive integer.')

  /** VS Code accepts a line and optional column after the Windows file path. */
  const path = resolveTarget(target)
  if (line) runWindows('code', '--reuse-window', '--goto', [path, ...args].join(':'))
  else runWindows('code', '--reuse-window', path)
}
