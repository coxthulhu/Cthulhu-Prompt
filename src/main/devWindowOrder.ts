import type { BrowserWindow } from 'electron'
import { createServer } from 'node:net'
import koffi from 'koffi'
import { windowSessions } from './IpcFramework/WindowSessions'

/** Front to back. App windows keep their session IDs, other windows keep their native handles. */
type WindowOrder = (string | number)[]
type RestoreWindow = (window: BrowserWindow, id: string) => void

const handleOf = (window: BrowserWindow): bigint => koffi.decode(window.getNativeWindowHandle(), 'void *')

/** Load the desktop APIs only in a watched development process. */
export function setupDevWindowOrder(): RestoreWindow | undefined {
  const pipe = process.env.CTHULHU_WINDOW_PIPE
  const saved = process.env.CTHULHU_WINDOW_ORDER
  if (!pipe && !saved) return

  const user32 = koffi.load('user32.dll')
  const getTopWindow = user32.func('void * __stdcall GetTopWindow(void *parent)')
  const getWindow = user32.func('void * __stdcall GetWindow(void *hwnd, unsigned int command)')
  const getForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()')
  const isVisible = user32.func('int __stdcall IsWindowVisible(void *hwnd)')
  const isMinimized = user32.func('int __stdcall IsIconic(void *hwnd)')
  const getWindowLong = user32.func('long __stdcall GetWindowLongW(void *hwnd, int index)')
  const setWindowPos = user32.func(
    'int __stdcall SetWindowPos(void *hwnd, void *after, int x, int y, int width, int height, unsigned int flags)'
  )
  const GW_HWNDNEXT = 2
  const GWL_EXSTYLE = -20
  const WS_EX_TOPMOST = 0x0008
  const SWP_NOSIZE = 0x0001
  const SWP_NOMOVE = 0x0002
  const SWP_NOACTIVATE = 0x0010

  /** Inserting after an always-on-top window could promote the app to that group. */
  const canFollow = (hwnd: bigint): boolean =>
    !!isVisible(hwnd) && !isMinimized(hwnd) && !(getWindowLong(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST)

  /** Only the Vite watcher requests this snapshot, just before replacing Electron. */
  if (pipe) {
    const server = createServer((socket) => {
      socket.on('error', () => socket.destroy())
      const sessions = windowSessions()
      // Keep the last complete order if another rebuild interrupts this restore.
      if (!sessions.length || sessions.some(({ window }) => !window.isFocusable())) {
        socket.end()
        return
      }
      const pending = new Map(sessions.map(({ id, window }) => [handleOf(window), id]))
      const order: WindowOrder = []
      const seen = new Set<bigint>()
      // Stop if the desktop changes underneath us and a handle is encountered twice.
      let hwnd = getTopWindow(null)
      while (hwnd && pending.size && !seen.has(hwnd)) {
        seen.add(hwnd)
        const id = pending.get(hwnd)
        if (id) {
          order.push(id)
          pending.delete(hwnd)
        } else if (canFollow(hwnd)) {
          order.push(Number(hwnd))
        }
        hwnd = getWindow(hwnd, GW_HWNDNEXT)
      }
      socket.end(pending.size ? '' : JSON.stringify(order))
    })
    server.on('error', (error) => console.warn('Could not share development window order', error))
    server.listen(pipe).unref()
  }

  if (!saved) return
  const order: WindowOrder = JSON.parse(saved)
  const restored = new Map<string, bigint>()
  return (window, id) => {
    if (!window.isVisible()) window.showInactive()
    const hwnd = handleOf(window)
    const index = order.indexOf(id)
    // A window may have closed, or a peer above this one may still be loading.
    let after: bigint | null = null
    for (let i = index - 1; i >= 0; i--) {
      const entry = order[i]
      const candidate = typeof entry === 'string' ? restored.get(entry) : BigInt(entry)
      if (candidate && canFollow(candidate)) {
        after = candidate
        break
      }
    }
    // A null insert-after handle restores the frontmost normal window without activation.
    if (!after && index < 0) {
      const foreground = getForegroundWindow()
      if (foreground && canFollow(foreground)) after = foreground
    }
    if (!setWindowPos(hwnd, after, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE)) {
      console.warn('Windows could not restore the development window order.')
    }
    restored.set(id, hwnd)
    window.setFocusable(true)
    window.setOpacity(1)
  }
}
