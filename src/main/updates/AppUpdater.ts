import { app, ipcMain } from 'electron'
import { getMainWindow, windowSessions } from '../IpcFramework/WindowSessions'
import { gt, valid } from 'semver'
import type { AppUpdateState } from '@shared/runtime/AppUpdates'
import { createUpdateSource, type UpdateRelease, type UpdateSource } from './UpdateSource'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { checkProviderUpdates } from './Providers'

/** Single process-wide snapshot survives renderer reloads and window navigation. */
let state: AppUpdateState
/** Release selected by the most recent successful check. */
let release: UpdateRelease | null = null
/** External updater used by this app session. */
let source: UpdateSource
/** Only the updater's own final quit may bypass the ordinary window-close guard. */
let installing = false
/** Final countdown after every renderer has flushed. */
let restartTimer: ReturnType<typeof setTimeout> | undefined
/** Highest version attempted this session prevents automatic retries of failed downloads. */
let attemptedVersion: string | null = null
/** Only this fully downloaded version may be offered for installation. */
let downloadedVersion: string | null = null
/** Exit cancellation must not report a failed update to a closing renderer. */
let quitting = false

/** Only explicit restart preparation blocks ordinary window closing. */
export const isUpdateRestarting = (): boolean => state?.status === 'restarting'

/** Allows the installer handoff to pass through the normal window close guard. */
export const isUpdateInstalling = (): boolean => installing

/** Publishes an entire snapshot so late subscribers can recover with getState. */
const publish = (changes: Partial<AppUpdateState>): void => {
  state = { ...state, ...changes }
  getMainWindow()?.webContents.send('app-updates-changed', state)
}

/** Releases interaction and restart guards when an update fails while the app is open. */
const updateFailed = (error: Error): void => {
  if (quitting) return
  console.error('Application update failed:', error)
  if (installing) {
    for (const { window } of windowSessions()) window.setEnabled(true)
  }
  installing = false
  clearTimeout(restartTimer)
  restartTimer = undefined
  publish({ status: 'update-error' })
}

/** Reads committed settings so changes apply to subsequent checks without restarting. */
const automaticUpdatesEnabled = (): boolean =>
  getRequiredSystemSettingsEntry().committed.automaticUpdates

/** Reads the committed channel so changes apply to the next check without restarting. */
const prereleasesEnabled = (): boolean =>
  getRequiredSystemSettingsEntry().committed.updateChannel === 'prerelease'

/** Checks the selected channel; only enabled automatic checks start downloading new updates. */
const check = async (automatic: boolean, startup = false): Promise<void> => {
  if ((automatic && !automaticUpdatesEnabled()) || isUpdateRestarting()) return
  // A slow app download must not suppress another provider's scheduled check.
  if (!startup) checkProviderUpdates(automatic)
  if (state.status === 'checking' || state.status === 'downloading') return
  /** A failed background check must preserve an existing ready update or manual retry. */
  const previousStatus = state.status
  publish({ status: 'checking' })
  try {
    /** Date lookup failures never prevent release discovery. */
    const [releases, currentReleaseDate] = await Promise.all([
      source.releases(), source.currentReleaseDate().catch(() => null)
    ])
    /** Prereleases are candidates only on the prerelease channel. */
    const includePrereleases = prereleasesEnabled()
    /** Highest channel version wins, so a later-published patch to an older line never replaces a newer release. */
    release = null
    for (const candidate of releases) {
      if ((includePrereleases || !candidate.prerelease) && valid(candidate.version) &&
        (!release || gt(candidate.version, release.version))) release = candidate
    }
    /** Semantic comparison prohibits downgrades even for unpublished running versions. */
    const hasUpdate = !!release && gt(release.version, source.currentVersion)
    publish({
      status: !hasUpdate ? 'current' : downloadedVersion === release!.version ? 'ready'
        : attemptedVersion === release!.version ? 'update-error' : 'available',
      currentReleaseDate,
      latestVersion: release?.version ?? null,
      latestReleaseDate: release?.publishedAt ?? null,
      hasUpdate
    })
    // A check that began before automatic updates were disabled must not start a download.
    if (automatic && automaticUpdatesEnabled() && hasUpdate &&
      (!attemptedVersion || gt(release!.version, attemptedVersion))) void download()
  } catch (error) {
    console.error('Application update check failed:', error)
    publish({ status: previousStatus === 'ready' || previousStatus === 'update-error' ? previousStatus : 'check-error' })
  }
}

/** Downloads automatically once per newer version or after an explicit download or retry. */
const download = async (): Promise<void> => {
  if (source.mode !== 'installed' || !release || !state.hasUpdate ||
    (state.status !== 'available' && state.status !== 'update-error')) return
  if (!attemptedVersion || gt(release.version, attemptedVersion)) attemptedVersion = release.version
  downloadedVersion = null
  publish({ status: 'downloading', percent: 0, transferred: 0, total: 0 })
  try {
    await source.download(release, (progress) => publish(progress))
    if (!quitting) {
      downloadedVersion = release.version
      publish({ status: 'ready', percent: 100 })
    }
  } catch (error) {
    updateFailed(error as Error)
  }
}

/** Registers the updater bridge and starts the shared startup/15-minute checking loop. */
export const setupAppUpdater = (saveWindows: () => Promise<void>, substitute?: UpdateSource): void => {
  source = substitute ?? createUpdateSource(updateFailed)
  state = {
    mode: source.mode, currentVersion: source.currentVersion, currentReleaseDate: null,
    latestVersion: null, latestReleaseDate: null, status: 'current', hasUpdate: false,
    percent: 0, transferred: 0, total: 0, notificationDismissed: false
  }
  ipcMain.handle('app-updates-state', () => state)
  ipcMain.handle('app-updates-check', () => { void check(false) })
  ipcMain.handle('app-updates-download', () => { void download() })
  ipcMain.handle('app-updates-install', async ({ sender }) => {
    if (sender !== getMainWindow()?.webContents || state.status !== 'ready') return
    publish({ status: 'restarting' })
    try {
      await saveWindows()
      restartTimer = setTimeout(() => {
        try {
          installing = true
          source.install()
        } catch (error) { updateFailed(error as Error) }
      }, 1000)
    } catch (error) { updateFailed(error as Error) }
  })
  ipcMain.handle('app-updates-dismiss', () => {
    if (state.status === 'ready' || (state.mode === 'portable' && state.status === 'available')) {
      publish({ notificationDismissed: true })
    }
  })
  /** Keep the schedule while disabled so re-enabling resumes at the next 15-minute tick. */
  const interval = setInterval(() => { void check(true) }, 15 * 60 * 1000)
  app.on('will-quit', () => {
    quitting = true
    source.cancelDownload()
    clearInterval(interval)
    clearTimeout(restartTimer)
  })
  // setupProviders already started the initial provider checks independently of this preference.
  void check(true, true)
}
