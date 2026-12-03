import { getCollectionContentKind, getFinalizedEntries, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptContentStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'

/** Finalized prompt paired with the collection-content owner used by navigation. */
export type FinalizedPromptWithOwner = {
  contentOwnerId: string
  promptId: string
}

/** Projects the collection's shared final ordering onto the current prompt and template rows. */
export const collectFinalizedPrompts = (
  collection: PromptCollection,
  statusFolderId: PromptStatusFolderId,
  contentById: Readonly<Record<string, { status?: PromptContentStatus; finalizedAt?: string }>>
): FinalizedPromptWithOwner[] =>
  getFinalizedEntries(collection, statusFolderId, (entry) =>
    entry.kind === getCollectionContentKind(collection.kind) ? contentById[entry.id] : undefined
  ).map(({ id }) => ({ contentOwnerId: collection.id, promptId: id }))
