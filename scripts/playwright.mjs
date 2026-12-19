import process from 'node:process'
import { runWindows } from './runWindows.mjs'

// Use the Windows runner that builds the test app and manages Electron profiles.
runWindows('py', '-3', 'RunPlaywrightCompact.py', ...process.argv.slice(2))
