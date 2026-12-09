import { isPromptInstructionSetStatus, PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import type { DomainChange, DomainPlanner, DomainTarget } from '@shared/domain/DomainChanges'
import { parseIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { getPromptStatusFolderContentIds, planCollectionEntryMove } from '@shared/domain/markdown-content/MarkdownContent'
import { promptInstructionSetEntryRef, promptEntryRef } from '@shared/domain/OrderContainer'
import { getPromptStatusFolderDefinition, isFinalPromptStatus, isPromptStatus, PromptStatus, type PromptLocation } from '@shared/domain/prompt/Prompt'
import { collectionItemLabel, type PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'
import { resolvePromptTitleUpdateForPromptIds } from '@shared/domain/prompt/promptFallbackTitle'

/** Renderer-authored command setting the complete location of one prompt or instruction set. */
export type SetPromptLocationDomainCommand = {
  kind: PromptCollectionKind
  sourcePromptCollectionId: string
  promptId: string
  location: PromptLocation
  modifiedAt: string
}

/** Parses the exact shared location shape, including automatic final-status ordering. */
export const parsePromptLocation = (value: unknown): PromptLocation | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw location fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 4 ||
    typeof record.promptCollectionId !== 'string' ||
    (record.categoryId !== null && typeof record.categoryId !== 'string') ||
    (record.previousEntryId !== null && typeof record.previousEntryId !== 'string') ||
    (!isPromptStatus(record.status) && !isPromptInstructionSetStatus(record.status)) ||
    (isFinalPromptStatus(record.status) && record.previousEntryId !== null)
  ) return null
  return record as PromptLocation
}

/** Strictly validates the unified IPC command and instruction-set-specific status restrictions. */
export const parseSetPromptLocationDomainCommand = (value: unknown): SetPromptLocationDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated before selecting an entity collection. */
  const record = value as Record<string, unknown>
  /** Complete destination shared by all location callers. */
  const location = parsePromptLocation(record.location)
  if (
    Object.keys(record).length !== 5 ||
    (record.kind !== 'prompt' && record.kind !== 'instructionSet' && record.kind !== 'routine') ||
    typeof record.sourcePromptCollectionId !== 'string' ||
    typeof record.promptId !== 'string' ||
    !location ||
    (record.kind !== 'prompt' ? !isPromptInstructionSetStatus(location.status) : !isPromptStatus(location.status)) ||
    parseIsoSecondTimestamp(record.modifiedAt) === null
  ) return null
  return { ...record, location } as SetPromptLocationDomainCommand
}

/** Plans ordering, ownership, and status metadata atomically for prompts and instruction sets. */
export const planSetPromptLocationDomainMutation: DomainPlanner<SetPromptLocationDomainCommand> = (state, command) => {
  /** Explicit content kind and complete destination carried by the validated command. */
  const { kind, location, promptId } = command
  /** Authoritative collection selected by the command's validated content kind. */
  const entityType = kind === 'instructionSet' ? 'promptInstructionSet' : 'prompt'
  /** Canonical content whose current status determines its source layout. */
  const prompt = state.get(entityType, promptId)
  /** Claimed source collection used to verify ownership. */
  const source = state.get('promptCollection', command.sourcePromptCollectionId)
  /** Collection receiving the complete location. */
  const destination = state.get('promptCollection', location.promptCollectionId)
  /** Current physical status folder, including older instruction set records with no status. */
  const sourceStatus = getPromptStatusFolderDefinition(prompt?.status ?? (kind === 'instructionSet' ? PromptInstructionSetStatus.Active : PromptStatus.Todo))
  /** Actual owner included in conflict snapshots when the renderer source is stale. */
  const actualSource = state.getAll('promptCollection').find((collection) =>
    collection.kind === kind && getPromptStatusFolderContentIds(collection, sourceStatus.id).includes(promptId)
  )
  /** Unique collection targets needed to reconcile an ownership or placement conflict. */
  const targets: DomainTarget[] = [
    ...Array.from(new Set([actualSource?.id ?? command.sourcePromptCollectionId, location.promptCollectionId]))
      .map((id) => ({ entityType: 'promptCollection' as const, id })),
    { entityType, id: promptId }
  ]
  if (
    !source || !destination || !prompt || source.kind !== kind || destination.kind !== kind ||
    actualSource?.id !== source.id ||
    (kind !== 'prompt' ? !isPromptInstructionSetStatus(location.status) : !isPromptStatus(location.status))
  ) return { status: 'conflict', reason: 'Prompt location ownership conflict', targets }

  /** Destination workflow and its category or finalization ordering. */
  const destinationStatus = getPromptStatusFolderDefinition(location.status)
  /** Status changes own modified/finalized timestamps; pure moves retain their timestamps. */
  const changesStatus = (prompt.status ?? (kind === 'instructionSet' ? PromptInstructionSetStatus.Active : PromptStatus.Todo)) !== location.status
  /** Finalization is retained within one final status and cleared on restoration. */
  const finalizedAt = isFinalPromptStatus(location.status)
    ? !changesStatus && prompt.finalizedAt ? prompt.finalizedAt : command.modifiedAt
    : undefined
  /** Destination-safe fallback title preserves existing cross-collection move behavior. */
  const fallbackTitle = source.id !== destination.id && prompt.title.trim().length === 0
    ? resolvePromptTitleUpdateForPromptIds({
        promptIds: getPromptStatusFolderContentIds(destination, destinationStatus.id).filter((id) => id !== promptId),
        lookupPrompt: (id) => state.get(entityType, id),
        promptId,
        currentTitle: prompt.title,
        currentFallbackTitle: prompt.fallbackTitle,
        nextTitle: prompt.title,
        defaultFallbackTitle: `New ${collectionItemLabel[kind]}`
      }).fallbackTitle
    : prompt.fallbackTitle
  /** Ordered reference shared by source removal and destination insertion. */
  const entry = kind === 'instructionSet' ? promptInstructionSetEntryRef(promptId) : promptEntryRef(promptId)

  try {
    /** Collection layout updates, empty when the content already sits at this location. */
    const changes: DomainChange[] = planCollectionEntryMove({
      source,
      sourceStatusFolderId: sourceStatus.id,
      destination,
      destinationStatusFolderId: destinationStatus.id,
      entry,
      content: prompt,
      categoryId: location.categoryId,
      previousEntryId: location.previousEntryId
    })
    changes.push({
      type: 'update',
      entityType,
      id: promptId,
      recipe: (draft) => {
        draft.status = location.status
        draft.fallbackTitle = fallbackTitle
        if (changesStatus) draft.modifiedAt = command.modifiedAt
        if (location.categoryId === null) delete draft.category
        else draft.category = location.categoryId
        if (finalizedAt) draft.finalizedAt = finalizedAt
        else delete draft.finalizedAt
      }
    } as DomainChange)
    return changes
  } catch {
    return { status: 'conflict', reason: 'Prompt location placement conflict', targets }
  }
}
