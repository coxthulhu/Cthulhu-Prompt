import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { removeContentFromTabSession } from '@shared/domain/ui-state/TabSession'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { deleteAttachedNoteUiState } from '@shared/domain/ui-state/AttachedNoteUiState'
import type {
  DomainChange,
  DomainMutationConflict,
  DomainPlanner,
  DomainState,
  DomainTarget
} from '@shared/domain/DomainChanges'
import {
  getMarkdownContentIds,
  getOrderedMarkdownContentIds,
  getPromptStatusFolderContentIds,
  placeMarkdownContentInCategoryOrder
} from '@shared/domain/markdown-content/MarkdownContent'
import { parseIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { promptEntryRef, promptInstructionSetEntryRef, removeEntry } from '@shared/domain/OrderContainer'
import {
  getContentStatusFolderEntryStatus,
  getPromptStatusFolderDefinition,
  isPromptStatusFolderId,
  PROMPT_STATUS_FOLDER_REGISTRY,
  type PromptContentStatus,
  PromptStatusFolderId,
  type PromptPersisted,
  type PromptInstructionSetReference
} from '@shared/domain/prompt/Prompt'
import {
  collectionItemLabel,
  removeCategoryOrderEntry,
  type CollectionContentEntry,
  type PromptCollectionContentKind
} from '@shared/domain/prompt-collection/PromptCollection'
import {
  DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE,
  resolvePromptTitleUpdateForPromptIds
} from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptInstructionSetPersisted } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'

/** Renderer-authored command for creating one prompt at an exact collection position. */
export type CreatePromptDomainCommand = {
  /** Category-ordered group receiving the new prompt. */
  statusFolderId: PromptStatusFolderId
  promptCollectionId: string
  contentId: string
  title: string
  fallbackTitle: string
  promptText: string
  createdAt: string
  categoryId: string | null
  previousEntryId: string | null
  instructionSets?: PromptInstructionSetReference[] | null
}

/** Renderer-authored command for creating one instruction set at an exact collection position. */
export type CreatePromptInstructionSetDomainCommand = {
  promptCollectionId: string
  contentId: string
  title: string
  fallbackTitle: string
  instructionSetText: string
  createdAt: string
  categoryId: string | null
  previousEntryId: string | null
}

/** Renderer-authored command for deleting one prompt or instruction set and its editor state. */
export type DeleteMarkdownContentDomainCommand = {
  libraryId: string
  promptCollectionId: string
  contentId: string
}

/** Strict runtime parser for prompt or instruction set deletion commands. */
export const parseDeleteMarkdownContentDomainCommand = (
  value: unknown
): DeleteMarkdownContentDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 3 ||
    typeof record.libraryId !== 'string' ||
    typeof record.promptCollectionId !== 'string' ||
    typeof record.contentId !== 'string'
  ) {
    return null
  }
  return record as DeleteMarkdownContentDomainCommand
}

/** Renderer-authored command for replacing editable prompt fields. */
export type UpdatePromptDomainCommand = {
  contentId: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  promptText: string
  instructionSets?: PromptInstructionSetReference[] | null
}

/** Renderer-authored command for replacing editable instruction set fields. */
export type UpdatePromptInstructionSetDomainCommand = {
  contentId: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  instructionSetText: string
}

/** Parses one ordered instruction set reference array. */
const parsePromptInstructionSetReferences = (
  value: unknown
): PromptInstructionSetReference[] | null | undefined => {
  if (value === undefined || value === null) return value
  if (!Array.isArray(value)) return undefined
  /** Strict instruction set references parsed from the command candidate. */
  const references: PromptInstructionSetReference[] = []
  for (const candidate of value) {
    if (
      typeof candidate !== 'object' ||
      candidate === null ||
      Array.isArray(candidate) ||
      Object.keys(candidate).length !== 1 ||
      typeof (candidate as Record<string, unknown>).id !== 'string'
    ) {
      return undefined
    }
    references.push({ id: (candidate as Record<string, string>).id })
  }
  return references
}

/** Strict runtime parser for prompt creation commands. */
export const parseCreatePromptDomainCommand = (
  value: unknown
): CreatePromptDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  /** Optional instruction set references parsed separately to retain undefined versus null. */
  const instructionSets = parsePromptInstructionSetReferences(record.instructionSets)
  /** Whether an invalid present instruction sets value collapsed to undefined. */
  const hasInvalidInstructionSets = 'instructionSets' in record && record.instructionSets !== undefined && instructionSets === undefined
  /** Whether the command contains a field outside the exact prompt creation contract. */
  const hasUnknownField = Object.keys(record).some(
    (key) =>
      ![
        'promptCollectionId',
        'contentId',
        'title',
        'fallbackTitle',
        'promptText',
        'createdAt',
        'categoryId',
        'previousEntryId',
        'instructionSets',
        'statusFolderId'
      ].includes(key)
  )
  if (
    (Object.keys(record).length !== 9 && Object.keys(record).length !== 10) ||
    hasUnknownField ||
    !isPromptStatusFolderId(record.statusFolderId) ||
    PROMPT_STATUS_FOLDER_REGISTRY[record.statusFolderId].ordering !== 'category' ||
    typeof record.promptCollectionId !== 'string' ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    typeof record.promptText !== 'string' ||
    parseIsoSecondTimestamp(record.createdAt) === null ||
    (record.categoryId !== null && typeof record.categoryId !== 'string') ||
    (record.previousEntryId !== null && typeof record.previousEntryId !== 'string') ||
    hasInvalidInstructionSets
  ) {
    return null
  }
  return {
    promptCollectionId: record.promptCollectionId,
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    promptText: record.promptText,
    createdAt: record.createdAt as string,
    categoryId: record.categoryId,
    previousEntryId: record.previousEntryId,
    statusFolderId: record.statusFolderId,
    ...(instructionSets !== undefined ? { instructionSets } : {})
  }
}

/** Strict runtime parser for instruction set creation commands. */
export const parseCreatePromptInstructionSetDomainCommand = (
  value: unknown
): CreatePromptInstructionSetDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 8 ||
    typeof record.promptCollectionId !== 'string' ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    typeof record.instructionSetText !== 'string' ||
    parseIsoSecondTimestamp(record.createdAt) === null ||
    (record.categoryId !== null && typeof record.categoryId !== 'string') ||
    (record.previousEntryId !== null && typeof record.previousEntryId !== 'string')
  ) {
    return null
  }
  return {
    promptCollectionId: record.promptCollectionId,
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    instructionSetText: record.instructionSetText,
    createdAt: record.createdAt as string,
    categoryId: record.categoryId,
    previousEntryId: record.previousEntryId
  }
}

/** Strict runtime parser for prompt update commands. */
export const parseUpdatePromptDomainCommand = (
  value: unknown
): UpdatePromptDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  /** Optional instruction set references retaining undefined versus explicit null. */
  const instructionSets = parsePromptInstructionSetReferences(record.instructionSets)
  /** Whether a present instruction sets field failed strict reference parsing. */
  const hasInvalidInstructionSets = 'instructionSets' in record && instructionSets === undefined
  /** Whether the command contains a field outside the exact prompt update contract. */
  const hasUnknownField = Object.keys(record).some(
    (key) =>
      ![
        'contentId',
        'title',
        'fallbackTitle',
        'modifiedAt',
        'promptText',
        'instructionSets'
      ].includes(key)
  )
  if (
    (Object.keys(record).length !== 5 && Object.keys(record).length !== 6) ||
    hasUnknownField ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    parseIsoSecondTimestamp(record.modifiedAt) === null ||
    typeof record.promptText !== 'string' ||
    hasInvalidInstructionSets
  ) {
    return null
  }
  return {
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    modifiedAt: record.modifiedAt as string,
    promptText: record.promptText,
    ...(instructionSets !== undefined ? { instructionSets } : {})
  }
}

/** Strict runtime parser for instruction set update commands. */
export const parseUpdatePromptInstructionSetDomainCommand = (
  value: unknown
): UpdatePromptInstructionSetDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 5 ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    parseIsoSecondTimestamp(record.modifiedAt) === null ||
    typeof record.instructionSetText !== 'string'
  ) {
    return null
  }
  return {
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    modifiedAt: record.modifiedAt as string,
    instructionSetText: record.instructionSetText
  }
}

/** Plans creation of one prompt and its synchronized collection entry. */
export const planCreatePromptDomainMutation: DomainPlanner<CreatePromptDomainCommand> = (
  state,
  command
) => {
  /** Prompt collection that will own the new content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Existing entity occupying the requested stable prompt ID. */
  const existingPrompt = state.get('prompt', command.contentId)
  /** Collection and prompt targets returned for creation conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptCollection', id: command.promptCollectionId },
    { entityType: 'prompt', id: command.contentId }
  ]
  if (!promptCollection || promptCollection.kind === 'instructionSet' || existingPrompt ||
    (promptCollection.kind === 'routine' && command.statusFolderId !== PromptStatusFolderId.Active)) {
    return createConflict('Prompt creation conflict', targets)
  }

  /** Collision-free title fields for the new prompt. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getOrderedMarkdownContentIds(
      promptCollection,
      'prompt',
      command.statusFolderId
    ),
    lookupPrompt: (promptId) => state.get('prompt', promptId),
    promptId: command.contentId,
    currentFallbackTitle: command.fallbackTitle,
    defaultFallbackTitle: `New ${collectionItemLabel[promptCollection.kind]}`,
    nextTitle: command.title
  })
  /** Initial prompt data before category placement synchronization. */
  const prompt: PromptPersisted = {
    id: command.contentId,
    ...titleFields,
    createdAt: command.createdAt,
    modifiedAt: command.createdAt,
    promptText: command.promptText,
    ...(command.instructionSets !== undefined || promptCollection.kind === 'routine' ? { instructionSets: command.instructionSets ?? null } : {}),
    status: getContentStatusFolderEntryStatus(promptCollection.kind, command.statusFolderId)
  }

  /** Destination layout resolved from the creation group. */
  const layout = promptCollection.statusFolders[command.statusFolderId]
  if (layout.ordering !== 'category') return createConflict('Prompt creation group conflict', targets)

  try {
    /** Validated prompt data and category order for the requested placement. */
    const placement = placeMarkdownContentInCategoryOrder(
      layout.categoryOrder,
      prompt,
      promptEntryRef(command.contentId),
      command.categoryId,
      command.previousEntryId
    )
    return [
      {
        type: 'update',
        entityType: 'promptCollection',
        id: command.promptCollectionId,
        recipe: (draft) => {
          /** Ordered draft layout receiving the created prompt. */
          const draftLayout = draft.statusFolders[command.statusFolderId]
          if (draftLayout.ordering === 'category') draftLayout.categoryOrder = placement.categoryOrder
        }
      },
      {
        type: 'insert',
        entityType: 'prompt',
        id: command.contentId,
        data: placement.content
      }
    ]
  } catch {
    return createConflict('Prompt creation conflict', targets)
  }
}

/** Plans creation of one instruction set and its synchronized collection entry. */
export const planCreatePromptInstructionSetDomainMutation: DomainPlanner<
  CreatePromptInstructionSetDomainCommand
> = (state, command) => {
  /** Instruction set collection that will own the new content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Existing entity occupying the requested stable instruction set ID. */
  const existingInstructionSet = state.get('promptInstructionSet', command.contentId)
  /** Collection and instruction set targets returned for creation conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptCollection', id: command.promptCollectionId },
    { entityType: 'promptInstructionSet', id: command.contentId }
  ]
  if (!promptCollection || promptCollection.kind !== 'instructionSet' || existingInstructionSet) {
    return createConflict('Instruction set creation conflict', targets)
  }

  /** Collision-free title fields for the new instruction set. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getOrderedMarkdownContentIds(promptCollection, 'instructionSet'),
    lookupPrompt: (instructionSetId) => state.get('promptInstructionSet', instructionSetId),
    promptId: command.contentId,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title,
    defaultFallbackTitle: DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE
  })
  /** Initial instruction set data before category placement synchronization. */
  const instructionSet: PromptInstructionSetPersisted = {
    id: command.contentId,
    ...titleFields,
    createdAt: command.createdAt,
    modifiedAt: command.createdAt,
    instructionSetText: command.instructionSetText,
    status: PromptInstructionSetStatus.Active
  }

  try {
    /** Validated instruction set data and category order for the requested placement. */
    const placement = placeMarkdownContentInCategoryOrder(
      promptCollection.statusFolders.active.categoryOrder,
      instructionSet,
      promptInstructionSetEntryRef(command.contentId),
      command.categoryId,
      command.previousEntryId
    )
    return [
      {
        type: 'update',
        entityType: 'promptCollection',
        id: command.promptCollectionId,
        recipe: (draft) => {
          if (draft.kind === 'instructionSet') draft.statusFolders.active.categoryOrder = placement.categoryOrder
        }
      },
      {
        type: 'insert',
        entityType: 'promptInstructionSet',
        id: command.contentId,
        data: placement.content
      }
    ]
  } catch {
    return createConflict('Instruction set creation conflict', targets)
  }
}

/** Builds a planner conflict with a unique authoritative target set. */
const createConflict = (reason: string, targets: DomainTarget[]): DomainMutationConflict => ({
  status: 'conflict',
  reason,
  targets
})

/** Returns the ordered reference corresponding to a prompt or instruction set channel. */
const createContentEntryRef = (
  kind: PromptCollectionContentKind,
  contentId: string
): CollectionContentEntry =>
  kind === 'prompt' ? promptEntryRef(contentId) : promptInstructionSetEntryRef(contentId)

/** Summary-compatible markdown fields required by the shared movement planner. */
type MarkdownContentDomainProjection = {
  /** Attached note deleted in the same transaction as its owner. */
  attachedNoteId?: string
  id: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  category?: string
  status?: PromptContentStatus
}

/** Reads one prompt or instruction set projection from shared domain state. */
const getMarkdownContent = (
  state: DomainState,
  kind: PromptCollectionContentKind,
  contentId: string
): MarkdownContentDomainProjection | undefined =>
  kind === 'prompt'
    ? state.get('prompt', contentId)
    : state.get('promptInstructionSet', contentId)

/** Finds the collection that owns one prompt or instruction set. */
const findMarkdownContentOwner = (
  state: DomainState,
  kind: PromptCollectionContentKind,
  contentId: string
) =>
  state
    .getAll('promptCollection')
    .find(
      (collection) =>
        getMarkdownContentIds(collection, kind).includes(contentId)
    )

/** Creates a prompt- or instruction-set-specific shared deletion planner. */
const createDeletePlanner = (
  kind: PromptCollectionContentKind
): DomainPlanner<DeleteMarkdownContentDomainCommand> => (state, command) => {
  /** Requested collection that should own the deleted content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Requested prompt or instruction set projection. */
  const content = getMarkdownContent(state, kind, command.contentId)
  /** Library expected to own the requested collection. */
  const library = state
    .getAll('library')
    .find((candidate) =>
      getLibraryCollectionEntries(candidate).some(
        (entry) => entry.id === command.promptCollectionId
      )
    )
  /** Required collection and content targets returned for ownership conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptCollection', id: command.promptCollectionId },
    {
      entityType: kind === 'prompt' ? 'prompt' : 'promptInstructionSet',
      id: command.contentId
    }
  ]
  if (
    !promptCollection ||
    !content ||
    !getMarkdownContentIds(promptCollection, kind).includes(command.contentId) ||
    !library ||
    library.id !== command.libraryId
  ) {
    return createConflict('Markdown content deletion conflict', targets)
  }
  /** Category-order reference removed with the deleted content. */
  const entry = createContentEntryRef(kind, command.contentId)
  return [
    ...(state.get('libraryUiState', command.libraryId) ? [{
      type: 'update' as const, entityType: 'libraryUiState' as const, id: command.libraryId,
      recipe: (draft) => removeContentFromTabSession(draft, command.promptCollectionId, command.contentId, content.attachedNoteId)
    } satisfies DomainChange] : []),
    {
      type: 'update',
      entityType: 'promptCollection',
      id: command.promptCollectionId,
      recipe: (draft) => {
        for (const layout of Object.values(draft.statusFolders)) {
          if (layout.ordering === 'category') {
            layout.categoryOrder = removeCategoryOrderEntry(layout.categoryOrder, entry)
          } else {
            layout.entries = removeEntry(layout.entries, entry.kind, entry.id)
          }
        }
      }
    },
    ...(content.attachedNoteId ? [
      { type: 'delete' as const, entityType: 'note' as const, id: content.attachedNoteId },
      deleteAttachedNoteUiState(command.libraryId, content.attachedNoteId)
    ] : []),
    {
      type: 'delete',
      entityType: kind === 'prompt' ? 'prompt' : 'promptInstructionSet',
      id: command.contentId
    } as DomainChange
  ]
}

/** Plans prompt deletion and optional editor UI-state cleanup. */
export const planPromptDelete = createDeletePlanner('prompt')

/** Plans instruction set deletion and optional editor UI-state cleanup. */
export const planPromptInstructionSetDelete = createDeletePlanner('instructionSet')

/** Plans one complete editable prompt replacement. */
export const planPromptUpdate: DomainPlanner<UpdatePromptDomainCommand> = (
  state,
  command
) => {
  /** Prompt selected by the update command. */
  const prompt = state.get('prompt', command.contentId)
  /** collection owning the prompt and its filename-collision group. */
  const owner = findMarkdownContentOwner(state, 'prompt', command.contentId)
  /** Stable prompt target returned for missing-content conflicts. */
  const targets: DomainTarget[] = [{ entityType: 'prompt', id: command.contentId }]
  if (!prompt || !owner || !('promptText' in prompt)) {
    return createConflict('Prompt update conflict', targets)
  }
  /** Collision-free title fields resolved against authoritative sibling state. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getPromptStatusFolderContentIds(owner, getPromptStatusFolderDefinition(prompt.status).id),
    lookupPrompt: (promptId) => state.get('prompt', promptId),
    promptId: command.contentId,
    currentTitle: prompt.title,
    defaultFallbackTitle: `New ${collectionItemLabel[owner.kind]}`,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title
  })
  return [
    {
      type: 'update',
      entityType: 'prompt',
      id: command.contentId,
      recipe: (draft) => {
        Object.assign(draft, {
          ...titleFields,
          modifiedAt: command.modifiedAt,
          promptText: command.promptText
        })
        if (command.instructionSets === undefined) delete draft.instructionSets
        else draft.instructionSets = command.instructionSets
      }
    }
  ]
}

/** Plans one complete editable instruction set replacement. */
export const planPromptInstructionSetUpdate: DomainPlanner<UpdatePromptInstructionSetDomainCommand> = (
  state,
  command
) => {
  /** Instruction set selected by the update command. */
  const instructionSet = state.get('promptInstructionSet', command.contentId)
  /** collection owning the instruction set and its filename-collision group. */
  const owner = findMarkdownContentOwner(state, 'instructionSet', command.contentId)
  /** Stable instruction set target returned for missing-content conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptInstructionSet', id: command.contentId }
  ]
  if (!instructionSet || !owner || !('instructionSetText' in instructionSet)) {
    return createConflict('Instruction set update conflict', targets)
  }
  /** Collision-free title fields resolved against authoritative sibling state. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getPromptStatusFolderContentIds(
      owner,
      getPromptStatusFolderDefinition(instructionSet.status ?? PromptInstructionSetStatus.Active).id
    ),
    lookupPrompt: (instructionSetId) => state.get('promptInstructionSet', instructionSetId),
    promptId: command.contentId,
    currentTitle: instructionSet.title,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title,
    defaultFallbackTitle: DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE
  })
  return [
    {
      type: 'update',
      entityType: 'promptInstructionSet',
      id: command.contentId,
      recipe: (draft) => {
        Object.assign(draft, {
          ...titleFields,
          modifiedAt: command.modifiedAt,
          instructionSetText: command.instructionSetText
        })
      }
    }
  ]
}
