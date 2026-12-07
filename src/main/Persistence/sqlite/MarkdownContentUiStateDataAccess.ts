import { LibraryStateDataAccess } from './LibraryStateDataAccess'

/** Cleanup of legacy editor records before tab-session migration. */
export class MarkdownContentUiStateDataAccess {
  /** Prunes editors whose content no longer exists in the library. */
  static cleanupLibraryMarkdownContentUiState(libraryId: string, libraryContentIds: string[]): void {
    /** Content IDs still owned by this library. */
    const validIds = new Set(libraryContentIds)
    for (const contentId of LibraryStateDataAccess.listEntityIds(libraryId, 'markdown-editor')) {
      if (!validIds.has(contentId)) LibraryStateDataAccess.delete(libraryId, 'markdown-editor', contentId)
    }
  }
}
