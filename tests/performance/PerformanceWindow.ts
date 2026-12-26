import { expect, type ElectronApplication, type Page } from '@playwright/test'
import type { BrowserWindow } from 'electron'
import koffi from 'koffi'

const kernel32 = koffi.load('kernel32.dll')
const openProcess = kernel32.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)')
const getProcessInformation = kernel32.func(
  'int __stdcall GetProcessInformation(void *process, int infoClass, void *info, uint32_t size)'
)
const closeHandle = kernel32.func('int __stdcall CloseHandle(void *handle)')
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const PROCESS_POWER_THROTTLING = 4
const PROCESS_POWER_THROTTLING_EXECUTION_SPEED = 1

/** A system-managed policy leaves the effective QoS level up to Windows. */
export type RendererPowerPolicy = 'System managed' | 'HighQoS' | 'EcoQoS' | 'Unavailable'

/** Read the renderer's execution-speed policy once, outside the timed work. */
const readRendererPowerPolicy = (pid: number): RendererPowerPolicy => {
  const handle = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
  if (!handle) return 'Unavailable'
  try {
    /** PROCESS_POWER_THROTTLING_STATE holds Version, ControlMask and StateMask. */
    const info = new Uint32Array([1, 0, 0])
    if (!getProcessInformation(handle, PROCESS_POWER_THROTTLING, info, info.byteLength)) return 'Unavailable'
    const [, controlMask, stateMask] = info
    if (!(controlMask & PROCESS_POWER_THROTTLING_EXECUTION_SPEED)) return 'System managed'
    return stateMask & PROCESS_POWER_THROTTLING_EXECUTION_SPEED ? 'EcoQoS' : 'HighQoS'
  } finally {
    closeHandle(handle)
  }
}

/** Only return samples from a window that held desktop focus throughout the run. */
export const measureInForeground = async <T>(
  app: ElectronApplication, page: Page, measure: () => Promise<T>
) => {
  const nativeWindow = await app.browserWindow(page)
  await nativeWindow.evaluate((win: BrowserWindow) => win.focus())
  await expect.poll(() => nativeWindow.evaluate((win: BrowserWindow) => win.isFocused()), {
    message: 'The performance window could not gain desktop focus.'
  }).toBe(true)

  // Remember even a brief switch away and back without polling during frame collection.
  const focus = await nativeWindow.evaluateHandle((win: BrowserWindow) => {
    let lostFocus = !win.isFocused()
    const onBlur = () => { lostFocus = true }
    win.once('blur', onBlur)
    return {
      check() {
        if (lostFocus || !win.isFocused()) throw new Error('Performance window lost desktop focus. Discarding this run.')
        return win.webContents.getOSProcessId()
      },
      stop: () => win.off('blur', onBlur)
    }
  })
  try {
    // Let focus, Home and the profiler settle before the first measured transition.
    await page.waitForTimeout(1000)
    const rendererPowerPolicy = readRendererPowerPolicy(await focus.evaluate((state) => state.check()))
    const transitions = await measure()
    await focus.evaluate((state) => state.check())
    return { rendererPowerPolicy, transitions }
  } finally {
    await focus.evaluate((state) => { state.stop() })
    await focus.dispose()
    await nativeWindow.dispose()
  }
}
