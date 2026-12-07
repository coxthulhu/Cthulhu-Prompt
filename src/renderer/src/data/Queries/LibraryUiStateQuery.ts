import {
  LOAD_LIBRARY_UI_STATE_CHANNEL,
  type LoadLibraryUiStateRequest,
  type LoadLibraryUiStateResult
} from '@shared/domain/ui-state/UiState'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { ipcInvokeWithPayload } from '@renderer/data/IpcFramework/IpcRequestInvoke'
import { runLoad } from '@renderer/data/IpcFramework/Load'

/** Loads and reconciles every split UI-state collection for one selected library. */
export const loadLibraryUiState = async (libraryId: string): Promise<void> => {
  /** Authoritative library UI-state snapshot response. */
  const result = await runLoad(() =>
    ipcInvokeWithPayload<LoadLibraryUiStateResult, LoadLibraryUiStateRequest>(
      LOAD_LIBRARY_UI_STATE_CHANNEL,
      { libraryId }
    )
  )
  libraryUiStateCollection.utils.upsertAuthoritative(result.libraryUiState)
}
