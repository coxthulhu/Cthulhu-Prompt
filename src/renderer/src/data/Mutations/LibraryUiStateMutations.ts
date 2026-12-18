import { deepEquals } from '@tanstack/svelte-db'
import type { LibraryTab } from '@shared/domain/ui-state/TabSession'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import { planSaveSession, planSetTab } from '@shared/domain/ui-state/UiStateDomainMutations'
import { libraryTabCollection, libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { mutatePacedRendererDomainMutation, runImmediateRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'
import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'

/** Copies persisted fields without TanStack's virtual properties. */
export const readTab = (id: string): LibraryTab => {
  /** Private tab previously loaded with this window's membership. */
  const { libraryId, collectionId, openPromptId, newTab, views, history } = libraryTabCollection.get(id)!
  return { id, libraryId, collectionId, openPromptId, newTab, views, history }
}

/** Saves structural changes atomically and debounces independent viewport changes per tab. */
export const saveWindowTabs = (session: LibraryUiState, records: LibraryTab[]): void => {
  /** Membership already reflects any pending structural transaction. */
  const current = libraryUiStateCollection.get(session.windowId)!
  /** A tab's own scroll events never write unrelated tabs. */
  const tabs = records.filter((tab) => !libraryTabCollection.has(tab.id) || !deepEquals(readTab(tab.id), tab))
  if (current.selectedTabId !== session.selectedTabId || !deepEquals(current.tabIds, session.tabIds)) {
    void runIpcBestEffort(() => runImmediateRendererDomainMutation({
      mutation: { command: { ...session, tabs }, plan: planSaveSession },
      ipc: { channel: 'set-library-ui-state' }, renderer: {}
    }))
    return
  }
  for (const tab of tabs) {
    mutatePacedRendererDomainMutation({
      mutation: { command: tab, plan: planSetTab }, ipc: { channel: 'set-library-tab' }, renderer: {},
      pacing: { target: { entityType: 'libraryTab', id: tab.id }, debounceMs: AUTOSAVE_MS }
    })
  }
}
