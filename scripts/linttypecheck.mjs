import { runWindows } from './runWindows.mjs'

// A lint failure exits before the type checks start.
runWindows('node_modules/.bin/eslint.cmd', '--cache', '.')
runWindows('npm', 'run', 'typecheck')
