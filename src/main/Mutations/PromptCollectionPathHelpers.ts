import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { Library } from '@shared/domain/library/Library'
import { data } from '../Data/Data'

/** Returns loaded prompt collections in library order. */
export const collectLibraryPromptCollections = (library: Library): PromptCollection[] =>
  getLibraryCollectionEntries(library).flatMap((entry) => {
    /** Loaded collection referenced by the library. */
    const promptCollection = data.promptCollection.committedStore.getEntry(entry.id)?.committed
    return promptCollection ? [promptCollection] : []
  })
