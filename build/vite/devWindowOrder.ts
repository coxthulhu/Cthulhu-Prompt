import { randomUUID } from 'node:crypto'
import { createConnection } from 'node:net'
import { text } from 'node:stream/consumers'
import type { Plugin } from 'vite'

/** The watcher lives across Electron restarts. Each dev server has its own local pipe. */
export function devWindowOrder(): Plugin {
  const pipe = `\\\\.\\pipe\\cthulhu-prompt-${randomUUID()}`
  let firstBuild = true
  return {
    name: 'cthulhu:dev-window-order',
    async writeBundle() {
      if (!this.meta.watchMode) return
      if (firstBuild) {
        firstBuild = false
        process.env.CTHULHU_WINDOW_PIPE = pipe
        return
      }

      // electron-vite terminates the old process in closeBundle, without a before-quit event.
      const socket = createConnection(pipe)
      socket.setTimeout(500, () => socket.destroy())
      try {
        const order = await text(socket)
        if (order) process.env.CTHULHU_WINDOW_ORDER = order
      } catch {
        // A rapid second rebuild can arrive before the replacement has created its windows.
      } finally {
        socket.destroy()
      }
      process.env.CTHULHU_WINDOW_ORDER ??= '[]'
    }
  }
}
