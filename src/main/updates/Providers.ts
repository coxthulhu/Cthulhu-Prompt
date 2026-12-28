import { app, ipcMain } from 'electron'
import { gt } from 'semver'
import {
  providerActions, providerIds, type ProviderAction, type ProviderId, type ProviderState, type ProviderStates
} from '@shared/runtime/Providers'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { getMainWindow } from '../IpcFramework/WindowSessions'
import { cleanProviderFiles, installProvider, readInstalledCli, uninstallProvider } from '../Persistence/ProviderFiles'
import { providerErrorMessage } from './ProviderErrors'
import { latestProviderRelease, type ProviderRequest } from './ProviderReleases'

/** One operation per provider, independent of Settings navigation and the app updater. */
const states: ProviderStates = { codex: {}, claude: {}, antigravity: {} }
/** Cancellation affects only the selected download. */
const downloads = new Map<ProviderId, AbortController>()
/** Playwright supplies offline metadata and synthetic Windows downloads. */
let request: ProviderRequest

/** Send complete snapshots so a newly mounted Settings screen can join at any stage. */
function publish(id: ProviderId, state: ProviderState): void {
  states[id] = state
  getMainWindow()?.webContents.send('providers-changed', states)
}

/** Refresh local state before checking upstream, preserving the active release until activation succeeds. */
async function run(id: ProviderId, action: ProviderAction, automatic = false): Promise<void> {
  /** The managed files can still be removed after disabling a provider. */
  const enabled = getRequiredSystemSettingsEntry().committed.providerEnabled[id]
  if (action === 'cancel') {
    if (states[id].stage === 'Downloading') downloads.get(id)?.abort()
    return
  }
  if (states[id].stage || (!enabled && action !== 'uninstall')) return
  /** Preserve the last update offer on a transient error or a cancelled download. */
  let current = states[id]
  publish(id, { ...current, stage: action === 'uninstall' ? 'Uninstalling' : 'Checking' })
  try {
    if (action === 'uninstall') {
      await uninstallProvider(id)
      publish(id, {})
      return
    }
    /** Refresh only our own pointer, even if a global CLI is on PATH. */
    const cli = await readInstalledCli(id)
    if (cli?.version !== current.cli?.version) current = { cli }
    if (!cli && action === 'refresh') {
      publish(id, {})
      return
    }
    /** Resolve again on click in case a newer release appeared since the last check. */
    const release = await latestProviderRelease(id, request)
    if (cli) {
      current = { cli, update: gt(release.version, cli.version) ? release.version : undefined }
      if (action === 'refresh' || !current.update) {
        publish(id, current)
        return
      }
    }
    /** Keep the old version visible while the new one is being verified. */
    const controller = new AbortController()
    downloads.set(id, controller)
    current = { cli, update: current.update }
    /** Successful activation retires both the old version and its update offer. */
    const installed = await installProvider(id, release, request, controller.signal,
      (progress) => publish(id, { ...current, ...progress }))
    publish(id, { cli: installed })
  } catch (error) {
    if (downloads.get(id)?.signal.aborted) {
      publish(id, current)
      return
    }
    console.error(`Provider ${id} ${action} failed`, error)
    // Scheduled failures leave a working installation and any previous offer alone.
    if (automatic) {
      publish(id, current)
      return
    }
    /** The previous pointer remains active until the last step of an update succeeds. */
    const reassurance = action === 'install' && current.cli ? ' Your previous installation is unchanged.' : ''
    publish(id, { ...current, error: providerErrorMessage(id, states[id].stage, error) + reassurance })
  } finally {
    downloads.delete(id)
  }
}

/** Share the application's check schedule without starting provider downloads or opening its popup. */
export function checkProviderUpdates(automatic: boolean): void {
  for (const id of providerIds) {
    if (states[id].cli) void run(id, 'refresh', automatic)
  }
}

/** Discover installations locally even when the user has disabled all network checks. */
export async function setupProviders(fetchProvider: ProviderRequest = fetch): Promise<void> {
  request = fetchProvider
  await Promise.all(providerIds.map(async (id) => {
    try {
      states[id] = { cli: await readInstalledCli(id) }
      await cleanProviderFiles(id, states[id].cli?.version)
    } catch (error) {
      console.error(`Could not read ${id} installation`, error)
      states[id] = { error: 'Could not read the installation. Check folder permissions and refresh.' }
    }
  }))
  ipcMain.handle('providers-state', () => states)
  ipcMain.handle('providers-run', ({ sender }, id: ProviderId, action: ProviderAction) => {
    if (sender !== getMainWindow()?.webContents || !providerIds.includes(id) || !providerActions.includes(action)) return
    void run(id, action)
  })
  app.on('will-quit', () => {
    for (const controller of downloads.values()) controller.abort()
  })
}
