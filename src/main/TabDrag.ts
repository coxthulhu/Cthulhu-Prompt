import { BrowserWindow, screen, type Point } from 'electron'
import { join } from 'node:path'
import koffi from 'koffi'
import { WORK_TAB_SCREENS, type WorkTab } from '@shared/domain/user-persistence/UserPersistence'
import type { TabPreview, TabStrip } from '@shared/ipc/TabDrag'
import { parseArray, parseNumber, parseObject, parseString } from './IpcFramework/IpcValidation'
import { getMainWindow, windowSessions } from './IpcFramework/WindowSessions'
import { configureRendererSecurity, getRendererDevelopmentUrl } from './rendererSecurity'
import { transferTab } from './WindowLifecycle'

/** Win32 hit testing accounts for windows owned by other applications. */
const user32 = koffi.load('user32.dll')
/** WindowFromPoint takes the two signed screen coordinates by value. */
const pointType = koffi.struct({ x: 'int32_t', y: 'int32_t' })
/** Chromium may own a child HWND at the pointer. */
const windowFromPoint = user32.func('__stdcall', 'WindowFromPoint', 'void *', [pointType])
/** GA_ROOT walks the parent chain without following owners of separate top-level windows. */
const getAncestor = user32.func('void * __stdcall GetAncestor(void *hwnd, unsigned int flags)')

/** Headless tests supply the native hit on their virtual desktop. */
export const desktop = {
  /** Compare the top-level HWND with registered library windows only. */
  windowAt(point: Point): BrowserWindow | undefined {
    /** Electron uses DIPs, whereas Win32 expects physical pixels. */
    const handle = getAncestor(windowFromPoint(screen.dipToScreenPoint(point)), 2)
    return windowSessions().find(({ window }) => koffi.decode(window.getNativeWindowHandle(), 'void *') === handle)?.window
  }
}

/** Only visible, available title bars publish insertion slots. */
const strips = new WeakMap<BrowserWindow, TabStrip>()
/** Validate geometry before using renderer measurements to select a slot. */
const parseStrip = parseObject<TabStrip>({
  left: parseNumber, right: parseNumber, bottom: parseNumber, edges: parseArray(parseNumber)
})
/** The preview carries the grab point used to place a torn tab's window. */
const parsePreview = parseObject<TabPreview>({
  tab: parseObject<WorkTab>({
    id: parseString, title: parseString,
    screen: (value) => WORK_TAB_SCREENS.find((kind) => kind === value) ?? null
  }),
  width: parseNumber, height: parseNumber,
  windowOffset: parseObject<Point>({ x: parseNumber, y: parseNumber })
})

/** The desktop supports one captured mouse drag across all library windows. */
let drag: { source: BrowserWindow; preview: TabPreview } | undefined
/** Only one title bar can show a marker at a time. */
let marked: BrowserWindow | undefined
/** Lazily loaded once, outside the registered window sessions and their shutdown protocol. */
let overlay: BrowserWindow | undefined

/** Show the latest tab if the drag is still active when the preview document loads. */
const showPreview = (window: BrowserWindow): void => {
  if (!drag) return
  window.webContents.send('tab-preview', drag.preview)
  window.showInactive()
}

/** Create a click-through desktop surface without mounting the application or taking focus. */
const createOverlay = (preview: TabPreview): BrowserWindow => {
  /** The preview uses the same local renderer origin and palette as the title bar. */
  const directory = join(__dirname, '../renderer')
  /** Development serves both HTML entries from the same Vite server. */
  const server = getRendererDevelopmentUrl()
  /** The main window owns the lifetime of this shared, noninteractive surface. */
  const window = new BrowserWindow({
    width: preview.width, height: preview.height, show: false, frame: false, transparent: true,
    // Keep the requested width on the first move to a monitor with a different scale.
    resizable: false,
    alwaysOnTop: true, focusable: false, skipTaskbar: true, hasShadow: false, roundedCorners: false,
    webPreferences: { preload: join(__dirname, '../preload/tabPreview.js') }
  })
  window.setIgnoreMouseEvents(true)
  configureRendererSecurity(window, directory, server)
  getMainWindow()!.once('closed', () => overlay?.destroy())
  window.once('closed', () => { overlay = undefined })
  window.webContents.ipc.on('tab-preview-ready', () => showPreview(window))
  if (server) void window.loadURL(new URL('tab-preview.html', server).href)
  else void window.loadFile(join(directory, 'tab-preview.html'))
  return window
}

/** Select the nearest visible boundary, reserving the outer regions for the absolute first and last slots. */
const dropTarget = (source: BrowserWindow, point: Point) => {
  /** Never look through another application or the source window. */
  const window = desktop.windowAt(point)
  if (!window || window.isDestroyed()) return 'tear' as const
  /** A modal or loading window withdraws its slots but retains its 44px title bar. */
  const strip = strips.get(window)
  /** Convert from screen DIPs to the destination's title bar coordinates. */
  const bounds = window.getContentBounds()
  /** Horizontal pointer location in the receiving window. */
  const x = point.x - bounds.x
  if (x < 0 || x >= bounds.width || point.y < bounds.y || point.y >= bounds.y + (strip?.bottom ?? 44)) return 'tear' as const
  if (window === source || !strip) return
  if (x <= strip.left) return { window, index: 0, x: strip.left }
  if (x >= strip.right) return { window, index: strip.edges.length - 1, x: strip.right }
  /** Skip clipped edges without scrolling or shifting the destination tabs. */
  let distance = Infinity
  /** The slot index includes tabs scrolled off the left edge. */
  let index = 0
  for (const [slot, edge] of strip.edges.entries()) {
    if (edge < strip.left || edge > strip.right || Math.abs(edge - x) >= distance) continue
    distance = Math.abs(edge - x)
    index = slot
  }
  return { window, index, x: strip.edges[index] }
}

/** Remove a previous window's line before drawing the next one. */
const setMarker = (target?: ReturnType<typeof dropTarget>): void => {
  if (target === 'tear') target = undefined
  if (marked && marked !== target?.window && !marked.isDestroyed()) marked.webContents.send('tab-marker', null)
  marked = target?.window
  if (target) target.window.webContents.send('tab-marker', target.x)
}

/** Hide both indicators and release the captured tab exactly once. */
const finishDrag = (source: BrowserWindow): TabPreview | undefined => {
  if (drag?.source !== source) return
  /** The source renderer may only transfer its own selected tab. */
  const { preview } = drag
  drag = undefined
  overlay?.hide()
  setMarker()
  return preview
}

/** Bind drag messages to the registered window that sent them. */
export const registerTabDrag = (
  window: BrowserWindow, tearTab: (source: BrowserWindow, preview: TabPreview, point: Point) => void
): void => {
  /** These listeners belong only to this window's web contents. */
  const { ipc } = window.webContents
  ipc.on('tab-strip', (_, value: unknown) => {
    /** A null strip withdraws the window during a modal or library change. */
    const strip = parseStrip(value)
    if (strip?.edges.length) strips.set(window, strip)
    else strips.delete(window)
    if (drag && window !== drag.source) setMarker(dropTarget(drag.source, screen.getCursorScreenPoint()))
  })
  ipc.on('tab-drag-move', (_, value: unknown) => {
    /** Reapply both dimensions when a move crosses monitors with different scaling. */
    const preview = parsePreview(value)
    if (!preview || !Number.isInteger(preview.windowOffset.x) || !Number.isInteger(preview.windowOffset.y) ||
      !Number.isInteger(preview.width) || !Number.isInteger(preview.height) ||
      preview.width <= 0 || preview.width > 222 || preview.height <= 0 || preview.height > 44) return
    /** Read the actual desktop cursor even while the source holds pointer capture. */
    const point = screen.getCursorScreenPoint()
    /** Only entering floating mode changes the preview content. Further moves just reposition it. */
    const starting = !drag
    drag = { source: window, preview }
    overlay ??= createOverlay(preview)
    overlay.setBounds({ x: point.x + 4, y: point.y + 4, width: preview.width, height: preview.height })
    if (starting && !overlay.webContents.isLoadingMainFrame()) showPreview(overlay)
    setMarker(dropTarget(window, point))
  })
  ipc.on('tab-drag-finish', (_, drop: unknown) => {
    /** Cancellation and reentry into the source reorder band only dismiss the preview. */
    const preview = finishDrag(window)
    if (!preview || drop !== true) return
    /** Resolve both the native hit and the destination monitor from the release point. */
    const point = screen.getCursorScreenPoint()
    /** A blocked title bar accepts neither a transfer nor a tear. */
    const target = dropTarget(window, point)
    if (target === 'tear') tearTab(window, preview, point)
    else if (target) void transferTab(window, preview.tab.id, target)
  })
  /** A reloading or closing renderer can no longer complete its captured drag. */
  const release = (): void => {
    strips.delete(window)
    finishDrag(window)
    if (marked === window) setMarker()
  }
  window.webContents.on('did-navigate', release)
  window.once('closed', release)
}
