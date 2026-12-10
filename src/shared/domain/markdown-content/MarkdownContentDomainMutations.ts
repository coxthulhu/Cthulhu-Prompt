import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { removeContentFromTabSession } from '@shared/domain/ui-state/TabSession'
import { PromptRulesetStatus } from '@shared/domain/prompt-ruleset/PromptRuleset'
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
import { promptEntryRef, promptRulesetEntryRef, removeEntry } from '@shared/domain/OrderContainer'
import {
  getContentStatusFolderEntryStatus,
  getPromptStatusFolderDefinition,
  isPromptStatusFolderId,
  PROMPT_STATUS_FOLDER_REGISTRY,
  type PromptContentStatus,
  PromptStatusFolderId,
  type PromptPersisted,
  type PromptRulesetReference
} from '@shared/domain/prompt/Prompt'
import {
  collectionItemLabel,
  removeCategoryOrderEntry,
  type CollectionContentEntry,
  type PromptCollectionContentKind
} from '@shared/domain/prompt-collection/PromptCollection'
import {
  DEFAULT_PROMPT_RULESET_FALLBACK_TITLE,
  resolvePromptTitleUpdateForPromptIds
} from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptRulesetPersisted } from '@shared/domain/prompt-ruleset/PromptRuleset'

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
  rulesets?: PromptRulesetReference[] | null
}

/** Renderer-authored command for creating one ruleset at an exact collection position. */
export type CreatePromptRulesetDomainCommand = {
  promptCollectionId: string
  contentId: string
  title: string
  fallbackTitle: string
  rulesetText: string
  createdAt: string
  categoryId: string | null
  previousEntryId: string | null
}

/** Renderer-authored command for deleting one prompt or ruleset and its editor state. */
export type DeleteMarkdownContentDomainCommand = {
  libraryId: string
  promptCollectionId: string
  contentId: string
}

/** Strict runtime parser for prompt or ruleset deletion commands. */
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
  rulesets?: PromptRulesetReference[] | null
}

/** Renderer-authored command for replacing editable ruleset fields. */
export type UpdatePromptRulesetDomainCommand = {
  contentId: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  rulesetText: string
}

/** Parses one ordered ruleset reference array. */
const parsePromptRulesetReferences = (
  value: unknown
): PromptRulesetReference[] | null | undefined => {
  if (value === undefined || value === null) return value
  if (!Array.isArray(value)) return undefined
  /** Strict ruleset references parsed from the command candidate. */
  const references: PromptRulesetReference[] = []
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
  /** Optional ruleset references parsed separately to retain undefined versus null. */
  const rulesets = parsePromptRulesetReferences(record.rulesets)
  /** Whether an invalid present rulesets value collapsed to undefined. */
  const hasInvalidRulesets = 'rulesets' in record && record.rulesets !== undefined && rulesets === undefined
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
        'rulesets',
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
    hasInvalidRulesets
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
    ...(rulesets !== undefined ? { rulesets } : {})
  }
}

/** Strict runtime parser for ruleset creation commands. */
export const parseCreatePromptRulesetDomainCommand = (
  value: unknown
): CreatePromptRulesetDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 8 ||
    typeof record.promptCollectionId !== 'string' ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    typeof record.rulesetText !== 'string' ||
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
    rulesetText: record.rulesetText,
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
  /** Optional ruleset references retaining undefined versus explicit null. */
  const rulesets = parsePromptRulesetReferences(record.rulesets)
  /** Whether a present rulesets field failed strict reference parsing. */
  const hasInvalidRulesets = 'rulesets' in record && rulesets === undefined
  /** Whether the command contains a field outside the exact prompt update contract. */
  const hasUnknownField = Object.keys(record).some(
    (key) =>
      ![
        'contentId',
        'title',
        'fallbackTitle',
        'modifiedAt',
        'promptText',
        'rulesets'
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
    hasInvalidRulesets
  ) {
    return null
  }
  return {
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    modifiedAt: record.modifiedAt as string,
    promptText: record.promptText,
    ...(rulesets !== undefined ? { rulesets } : {})
  }
}

/** Strict runtime parser for ruleset update commands. */
export const parseUpdatePromptRulesetDomainCommand = (
  value: unknown
): UpdatePromptRulesetDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 5 ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    parseIsoSecondTimestamp(record.modifiedAt) === null ||
    typeof record.rulesetText !== 'string'
  ) {
    return null
  }
  return {
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    modifiedAt: record.modifiedAt as string,
    rulesetText: record.rulesetText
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
  if (!promptCollection || promptCollection.kind === 'ruleset' || existingPrompt ||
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
    ...(command.rulesets !== undefined || promptCollection.kind === 'routine' ? { rulesets: command.rulesets ?? null } : {}),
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

/** Plans creation of one ruleset and its synchronized collection entry. */
export const planCreatePromptRulesetDomainMutation: DomainPlanner<
  CreatePromptRulesetDomainCommand
> = (state, command) => {
  /** Ruleset collection that will own the new content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Existing entity occupying the requested stable ruleset ID. */
  const existingRuleset = state.get('promptRuleset', command.contentId)
  /** Collection and ruleset targets returned for creation conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptCollection', id: command.promptCollectionId },
    { entityType: 'promptRuleset', id: command.contentId }
  ]
  if (!promptCollection || promptCollection.kind !== 'ruleset' || existingRuleset) {
    return createConflict('Ruleset creation conflict', targets)
  }

  /** Collision-free title fields for the new ruleset. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getOrderedMarkdownContentIds(promptCollection, 'ruleset'),
    lookupPrompt: (rulesetId) => state.get('promptRuleset', rulesetId),
    promptId: command.contentId,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title,
    defaultFallbackTitle: DEFAULT_PROMPT_RULESET_FALLBACK_TITLE
  })
  /** Initial ruleset data before category placement synchronization. */
  const ruleset: PromptRulesetPersisted = {
    id: command.contentId,
    ...titleFields,
    createdAt: command.createdAt,
    modifiedAt: command.createdAt,
    rulesetText: command.rulesetText,
    status: PromptRulesetStatus.Active
  }

  try {
    /** Validated ruleset data and category order for the requested placement. */
    const placement = placeMarkdownContentInCategoryOrder(
      promptCollection.statusFolders.active.categoryOrder,
      ruleset,
      promptRulesetEntryRef(command.contentId),
      command.categoryId,
      command.previousEntryId
    )
    return [
      {
        type: 'update',
        entityType: 'promptCollection',
        id: command.promptCollectionId,
        recipe: (draft) => {
          if (draft.kind === 'ruleset') draft.statusFolders.active.categoryOrder = placement.categoryOrder
        }
      },
      {
        type: 'insert',
        entityType: 'promptRuleset',
        id: command.contentId,
        data: placement.content
      }
    ]
  } catch {
    return createConflict('Ruleset creation conflict', targets)
  }
}

/** Builds a planner conflict with a unique authoritative target set. */
const createConflict = (reason: string, targets: DomainTarget[]): DomainMutationConflict => ({
  status: 'conflict',
  reason,
  targets
})

/** Returns the ordered reference corresponding to a prompt or ruleset channel. */
const createContentEntryRef = (
  kind: PromptCollectionContentKind,
  contentId: string
): CollectionContentEntry =>
  kind === 'prompt' ? promptEntryRef(contentId) : promptRulesetEntryRef(contentId)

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

/** Reads one prompt or ruleset projection from shared domain state. */
const getMarkdownContent = (
  state: DomainState,
  kind: PromptCollectionContentKind,
  contentId: string
): MarkdownContentDomainProjection | undefined =>
  kind === 'prompt'
    ? state.get('prompt', contentId)
    : state.get('promptRuleset', contentId)

/** Finds the collection that owns one prompt or ruleset. */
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

/** Creates a prompt- or ruleset-specific shared deletion planner. */
const createDeletePlanner = (
  kind: PromptCollectionContentKind
): DomainPlanner<DeleteMarkdownContentDomainCommand> => (state, command) => {
  /** Requested collection that should own the deleted content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Requested prompt or ruleset projection. */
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
      entityType: kind === 'prompt' ? 'prompt' : 'promptRuleset',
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
      entityType: kind === 'prompt' ? 'prompt' : 'promptRuleset',
      id: command.contentId
    } as DomainChange
  ]
}

/** Plans prompt deletion and optional editor UI-state cleanup. */
export const planPromptDelete = createDeletePlanner('prompt')

/** Plans ruleset deletion and optional editor UI-state cleanup. */
export const planPromptRulesetDelete = createDeletePlanner('ruleset')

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
        if (command.rulesets === undefined) delete draft.rulesets
        else draft.rulesets = command.rulesets
      }
    }
  ]
}

/** Plans one complete editable ruleset replacement. */
export const planPromptRulesetUpdate: DomainPlanner<UpdatePromptRulesetDomainCommand> = (
  state,
  command
) => {
  /** Ruleset selected by the update command. */
  const ruleset = state.get('promptRuleset', command.contentId)
  /** collection owning the ruleset and its filename-collision group. */
  const owner = findMarkdownContentOwner(state, 'ruleset', command.contentId)
  /** Stable ruleset target returned for missing-content conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptRuleset', id: command.contentId }
  ]
  if (!ruleset || !owner || !('rulesetText' in ruleset)) {
    return createConflict('Ruleset update conflict', targets)
  }
  /** Collision-free title fields resolved against authoritative sibling state. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getPromptStatusFolderContentIds(
      owner,
      getPromptStatusFolderDefinition(ruleset.status ?? PromptRulesetStatus.Active).id
    ),
    lookupPrompt: (rulesetId) => state.get('promptRuleset', rulesetId),
    promptId: command.contentId,
    currentTitle: ruleset.title,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title,
    defaultFallbackTitle: DEFAULT_PROMPT_RULESET_FALLBACK_TITLE
  })
  return [
    {
      type: 'update',
      entityType: 'promptRuleset',
      id: command.contentId,
      recipe: (draft) => {
        Object.assign(draft, {
          ...titleFields,
          modifiedAt: command.modifiedAt,
          rulesetText: command.rulesetText
        })
      }
    }
  ]
}
