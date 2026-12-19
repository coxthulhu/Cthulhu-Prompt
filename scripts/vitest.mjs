import process from 'node:process'
import { runWindows } from './runWindows.mjs'

runWindows('node_modules/.bin/vitest.cmd', 'run', 'tests/vitest', ...process.argv.slice(2))
