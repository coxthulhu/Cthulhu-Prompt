import { getFinalizedEntries, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptContentStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'

/** Finalized prompt paired with the collection-content owner used by navigation. */
export type FinalizedPromptWithOwner = {
  contentOwnerId: string
  promptId: string
}

/** Projects the collection's shared final ordering onto the current prompt, instruction set, and standalone note rows. */
export const collectFinalizedPrompts = (
  collection: PromptCollection,
  statusFolderId: PromptStatusFolderId,
  entryById: Readonly<Record<string, { status?: PromptContentStatus; finalizedAt?: string }>>
): FinalizedPromptWithOwner[] =>
  getFinalizedEntries(collection, statusFolderId, (entry) => entryById[entry.id])
    .map(({ id }) => ({ contentOwnerId: collection.id, promptId: id }))
