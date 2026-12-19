import process from 'node:process'
import { runWindows } from './runWindows.mjs'

runWindows('node_modules/.bin/prettier.cmd', '--plugin', 'prettier-plugin-svelte', '--write', '.', ...process.argv.slice(2))
