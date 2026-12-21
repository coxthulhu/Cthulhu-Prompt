import { app } from 'electron'
import type { UpdateMode } from '@shared/runtime/AppUpdates'
import { normalizeRuntimeEnvironment } from '@shared/runtime/runtimeConfig'

const DEV_ENVIRONMENT_VARIABLE = 'DEV_ENVIRONMENT' as const

const readEnvironment = () => normalizeRuntimeEnvironment(process.env[DEV_ENVIRONMENT_VARIABLE])

export const isDevEnvironment = (): boolean => readEnvironment() === 'DEV'

export const isPlaywrightEnvironment = (): boolean => readEnvironment() === 'PLAYWRIGHT'

export const isDevOrPlaywrightEnvironment = (): boolean => {
  const environment = readEnvironment()
  return environment === 'DEV' || environment === 'PLAYWRIGHT'
}

/** The taskbar and updater share electron-builder's portable executable markers. */
export const getBuildMode = (): UpdateMode => {
  if (!app.isPackaged || isDevEnvironment()) return 'development'
  return process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'installed'
}
