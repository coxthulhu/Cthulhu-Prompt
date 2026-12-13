import { runTests } from './runWindows.mjs'

// Use the separate Windows runner for real-display performance scenarios.
runTests('test:playwright-performance')
