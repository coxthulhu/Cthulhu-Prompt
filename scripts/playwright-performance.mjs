import process from 'node:process'
import { runWindows } from './runWindows.mjs'

// Use the separate Windows runner for real-display performance scenarios.
runWindows('py', '-3', 'RunPlaywrightPerformance.py', ...process.argv.slice(2))
