import { runWindows } from './runWindows.mjs'

// A lint failure exits before the type checks start.
runWindows('npm', 'run', 'lint')
runWindows('npm', 'run', 'typecheck')
