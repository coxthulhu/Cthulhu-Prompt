import { app, ipcMain } from 'electron'
import { gt } from 'semver'
import {
  providerActions, providerIds, providerNames, type ProviderAction, type ProviderId, type ProviderState, type ProviderStates
} from '@shared/runtime/Providers'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { getMainWindow } from '../IpcFramework/WindowSessions'
import { cleanProviderFiles, installProvider, readInstalledCli, uninstallProvider } from '../Persistence/ProviderFiles'
import { loginProvider, logoutProvider, readProviderAccount, type SignIn } from './ProviderAuth'
import { providerErrorMessage } from './ProviderErrors'
import { readProviderModels } from './ProviderModels'
import { latestProviderRelease, type ProviderRequest } from './ProviderReleases'

/** One operation per provider, independent of Settings navigation and the app updater. */
const states: ProviderStates = { codex: {}, claude: {}, antigravity: {} }
/** Cancellation affects only the selected provider. */
const downloads = new Map<ProviderId, AbortController>()
/** Keep pasted codes and process handles out of the renderer's snapshots. */
const logins = new Map<ProviderId, SignIn & { controller: AbortController }>()
/** Advanced Options can be saved while a scheduled release request is in flight. */
const pendingAccountChecks = new Set<ProviderId>()
/** Playwright supplies offline metadata and synthetic Windows downloads. */
let request: ProviderRequest

/** Send complete snapshots so a newly mounted Settings screen can join at any stage. */
function publish(id: ProviderId, state: ProviderState): void {
  states[id] = state
  if (!state.stage && pendingAccountChecks.delete(id)) {
    void run(id, 'checkAccount')
    return
  }
  getMainWindow()?.webContents.send('providers-changed', states)
}

/** Never forward raw process errors, which can include account data or a sign-in URL. */
async function checkAccount(id: ProviderId, current: ProviderState): Promise<ProviderState> {
  if (!current.cli) return current
  try {
    return { ...current, account: await readProviderAccount(id, current.cli.path), authError: undefined }
  } catch {
    return { ...current, account: undefined, authError: `Could not check the ${providerNames[id]} account. Check Advanced Options and refresh.` }
  }
}

/** Recheck the CLI after every sign-in attempt, including cancellation after a browser callback. */
async function changeAccount(id: ProviderId, current: ProviderState, logout: boolean): Promise<ProviderState> {
  /** If the CLI login changed elsewhere, use the new account instead of overwriting it. */
  const allowed = logout ? current.account && !current.account.logoutDisabled : current.account === null
  if (!current.cli || !allowed) return current
  /** Close the pending child on Cancel, shutdown, or T3 Code's five-minute deadline. */
  const controller = new AbortController()
  /** Keep the same deadline across the full interaction. */
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(300000)])
  /** An unsuccessful operation is distinct from a failed check of the resulting account. */
  let failed = false
  try {
    if (logout) {
      publish(id, { ...current, stage: 'Logging Out' })
      await logoutProvider(id, current.cli.path)
    } else {
      /** An active dialog can be recovered from the main snapshot on a renderer reload. */
      const flow: SignIn & { controller: AbortController } = {
        controller, signal,
        show: (login) => publish(id, { ...current, stage: 'Logging In', login })
      }
      logins.set(id, flow)
      flow.show({ phase: 'starting' })
      await loginProvider(id, current.cli.path, flow)
    }
  } catch {
    failed = true
  } finally {
    logins.delete(id)
  }
  publish(id, { ...current, stage: 'Checking Account' })
  /** The new CLI process sees what a future session will actually use. */
  const checked = await checkAccount(id, current)
  if (!controller.signal.aborted && !checked.authError && (failed || !!checked.account === logout)) {
    checked.authError = signal.aborted ? 'Sign-in expired. Try again.'
      : logout ? 'Could not log out. Check your login settings and try again.' : 'Could not finish signing in. Try again.'
  }
  return checked
}

/** Check the release independently so a slow server cannot delay the account or models. */
async function refresh(
  id: ProviderId, current: ProviderState, action: 'refresh' | 'checkAccount' | 'login' | 'logout', automatic = false
): Promise<void> {
  /** Only a full refresh also checks for a newer CLI. */
  const full = action === 'refresh'
  /** Keep the previous details under each spinner until its new result arrives. */
  const refreshing = { cli: full, account: true, models: true }
  /** Publish the results so far without releasing the provider's operation lock. */
  const report = () => publish(id, { ...current, stage: full ? 'Checking' : 'Checking Account', refreshing: { ...refreshing } })
  report()
  if (full) {
    /** Re-read the local pointer before launching either check. */
    const installed = await readInstalledCli(id)
    if (installed?.version !== current.cli?.version) current = { cli: installed }
  }
  /** A missing installation has no account, models or release to check. */
  const cli = current.cli
  if (!cli) {
    publish(id, full ? {} : current)
    return
  }
  /** Merge the offer into the latest snapshot, preserving a previous offer on failure. */
  const checkRelease = async () => {
    try {
      /** The CLI row is complete only when both local and remote versions are known. */
      const release = await latestProviderRelease(id, request)
      current = { ...current, error: undefined, update: gt(release.version, cli.version) ? release.version : undefined }
    } catch (error) {
      if (!automatic) current = { ...current, error: providerErrorMessage(id, 'Checking', error) }
    }
    refreshing.cli = false
    report()
  }
  /** Start the release request before waiting for authentication. */
  const release = full ? checkRelease() : undefined
  /** Login and logout recheck credentials first in case another application changed them. */
  let checked = await checkAccount(id, current)
  if (action === 'login' || action === 'logout') {
    checked = await changeAccount(id, checked, action === 'logout')
  }
  current = { ...current, account: checked.account, authError: checked.authError, modelError: undefined }
  refreshing.account = false
  if (checked.account) {
    report()
    try {
      /** Obtain the models only for the final confirmed account. */
      const models = await readProviderModels(id, cli.path)
      current = { ...current, models }
    } catch {
      current = { ...current, models: undefined, modelError: `Could not load ${providerNames[id]} models. Refresh to try again.` }
    }
  } else current = { ...current, models: undefined }
  refreshing.models = false
  if (refreshing.cli) report()
  await release
  publish(id, current)
}

/** Refresh local state before checking upstream, preserving the active release until activation succeeds. */
async function run(id: ProviderId, action: ProviderAction | 'updatesOnly', automatic = false): Promise<void> {
  /** The managed files can still be removed after disabling a provider. */
  const enabled = getRequiredSystemSettingsEntry().committed.providerEnabled[id]
  if (action === 'cancel') {
    if (states[id].stage === 'Downloading') downloads.get(id)?.abort()
    logins.get(id)?.controller.abort()
    return
  }
  if (!enabled && action !== 'uninstall') return
  if (states[id].stage) {
    if (action === 'checkAccount') pendingAccountChecks.add(id)
    return
  }
  /** Preserve the last update offer on a transient error or a cancelled download. */
  let current = states[id]
  /** Only an explicit install can download or replace a binary. */
  const installing = action === 'install' || action === 'installAndLogin'
  try {
    if (action === 'refresh' || action === 'checkAccount' || action === 'login' || action === 'logout') {
      await refresh(id, current, action, automatic)
      return
    }
    publish(id, { ...current, stage: action === 'uninstall' ? 'Uninstalling' : 'Checking' })
    if (action === 'uninstall') {
      await uninstallProvider(id)
      publish(id, {})
      return
    }
    /** Refresh only our own pointer, even if a global CLI is on PATH. */
    const cli = await readInstalledCli(id)
    if (cli?.version !== current.cli?.version) current = { cli }
    if (!cli && !installing) {
      publish(id, {})
      return
    }
    /** Resolve again on click in case a newer release appeared since the last check. */
    const release = await latestProviderRelease(id, request)
    if (cli) {
      current = { ...current, error: undefined, update: gt(release.version, cli.version) ? release.version : undefined }
      if (!installing) {
        publish(id, current)
        return
      }
    }
    if (!cli || current.update) {
      /** Keep the old version visible while the new one is being verified. */
      const controller = new AbortController()
      downloads.set(id, controller)
      current = { cli: await installProvider(id, release, request, controller.signal,
        (progress) => publish(id, { ...current, ...progress })) }
    }
    await refresh(id, current, action === 'installAndLogin' ? 'login' : 'checkAccount')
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
    const reassurance = installing && current.cli ? ' Your previous installation is unchanged.' : ''
    publish(id, { ...current, error: providerErrorMessage(id, states[id].stage, error) + reassurance })
  } finally {
    downloads.delete(id)
  }
}

/** Start newly enabled installations before acknowledging the save, without tying up the mutation queue. */
export function refreshEnabledProviders(before: Record<ProviderId, boolean>, after: Record<ProviderId, boolean>): void {
  for (const id of providerIds) {
    if (!before[id] && after[id] && states[id].cli) void run(id, 'refresh')
  }
}

/** Share the application's check schedule without starting provider downloads or opening its popup. */
export function checkProviderUpdates(automatic: boolean): void {
  for (const id of providerIds) {
    if (states[id].cli) void run(id, 'updatesOnly', automatic)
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
  // Start enabled account checks without delaying the window or requiring automatic updates.
  /** Include release discovery only when the user opted into automatic checks. */
  const startup = getRequiredSystemSettingsEntry().committed.automaticUpdates ? 'refresh' : 'checkAccount'
  for (const id of providerIds) if (states[id].cli) void run(id, startup, true)
  ipcMain.handle('providers-state', ({ sender }) => sender === getMainWindow()?.webContents ? states : undefined)
  ipcMain.handle('providers-run', ({ sender }, id: ProviderId, action: ProviderAction, response?: string) => {
    if (sender !== getMainWindow()?.webContents || !providerIds.includes(id) || !providerActions.includes(action)) return
    if (action === 'submit') {
      if (typeof response === 'string' && response.length <= 16384) logins.get(id)?.submit?.(response)
      return
    }
    void run(id, action)
  })
  app.on('will-quit', () => {
    for (const controller of downloads.values()) controller.abort()
    for (const login of logins.values()) login.controller.abort()
  })
}
