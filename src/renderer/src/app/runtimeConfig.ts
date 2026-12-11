import {
  DEFAULT_RUNTIME_CONFIG,
  normalizeAppVersion,
  normalizeRuntimeEnvironment,
  type RuntimeConfig
} from '@shared/runtime/runtimeConfig'

export const getRuntimeConfig = (): RuntimeConfig => {
  const config = window.runtimeConfig ?? DEFAULT_RUNTIME_CONFIG
  return {
    windowId: config.windowId,
    executionFolderName: config.executionFolderName ?? null,
    environment: normalizeRuntimeEnvironment(config.environment),
    appVersion: normalizeAppVersion(config.appVersion),
  }
}

export const isDevOrPlaywrightEnvironment = () => {
  const env = getRuntimeConfig().environment
  return env === 'DEV' || env === 'PLAYWRIGHT'
}
