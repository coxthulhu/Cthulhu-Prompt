import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { removeContentFromTabSession } from '@shared/domain/ui-state/TabSession'
import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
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
import { promptEntryRef, promptWorkflowEntryRef, removeEntry } from '@shared/domain/OrderContainer'
import {
  getContentStatusFolderEntryStatus,
  getPromptStatusFolderDefinition,
  isPromptStatusFolderId,
  PROMPT_STATUS_FOLDER_REGISTRY,
  type PromptContentStatus,
  PromptStatusFolderId,
  type PromptPersisted,
  type PromptWorkflowReference
} from '@shared/domain/prompt/Prompt'
import {
  collectionItemLabel,
  removeCategoryOrderEntry,
  type CollectionContentEntry,
  type PromptCollectionContentKind
} from '@shared/domain/prompt-collection/PromptCollection'
import {
  DEFAULT_PROMPT_WORKFLOW_FALLBACK_TITLE,
  resolvePromptTitleUpdateForPromptIds
} from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptWorkflowPersisted } from '@shared/domain/prompt-workflow/PromptWorkflow'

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
  workflows?: PromptWorkflowReference[] | null
}

/** Renderer-authored command for creating one workflow at an exact collection position. */
export type CreatePromptWorkflowDomainCommand = {
  promptCollectionId: string
  contentId: string
  title: string
  fallbackTitle: string
  workflowText: string
  createdAt: string
  categoryId: string | null
  previousEntryId: string | null
}

/** Renderer-authored command for deleting one prompt or workflow and its editor state. */
export type DeleteMarkdownContentDomainCommand = {
  libraryId: string
  promptCollectionId: string
  contentId: string
}

/** Strict runtime parser for prompt or workflow deletion commands. */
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
  workflows?: PromptWorkflowReference[] | null
}

/** Renderer-authored command for replacing editable workflow fields. */
export type UpdatePromptWorkflowDomainCommand = {
  contentId: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  workflowText: string
}

/** Parses one ordered workflow reference array. */
const parsePromptWorkflowReferences = (
  value: unknown
): PromptWorkflowReference[] | null | undefined => {
  if (value === undefined || value === null) return value
  if (!Array.isArray(value)) return undefined
  /** Strict workflow references parsed from the command candidate. */
  const references: PromptWorkflowReference[] = []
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
  /** Optional workflow references parsed separately to retain undefined versus null. */
  const workflows = parsePromptWorkflowReferences(record.workflows)
  /** Whether an invalid present workflows value collapsed to undefined. */
  const hasInvalidWorkflows = 'workflows' in record && record.workflows !== undefined && workflows === undefined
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
        'workflows',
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
    hasInvalidWorkflows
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
    ...(workflows !== undefined ? { workflows } : {})
  }
}

/** Strict runtime parser for workflow creation commands. */
export const parseCreatePromptWorkflowDomainCommand = (
  value: unknown
): CreatePromptWorkflowDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 8 ||
    typeof record.promptCollectionId !== 'string' ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    typeof record.workflowText !== 'string' ||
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
    workflowText: record.workflowText,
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
  /** Optional workflow references retaining undefined versus explicit null. */
  const workflows = parsePromptWorkflowReferences(record.workflows)
  /** Whether a present workflows field failed strict reference parsing. */
  const hasInvalidWorkflows = 'workflows' in record && workflows === undefined
  /** Whether the command contains a field outside the exact prompt update contract. */
  const hasUnknownField = Object.keys(record).some(
    (key) =>
      ![
        'contentId',
        'title',
        'fallbackTitle',
        'modifiedAt',
        'promptText',
        'workflows'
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
    hasInvalidWorkflows
  ) {
    return null
  }
  return {
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    modifiedAt: record.modifiedAt as string,
    promptText: record.promptText,
    ...(workflows !== undefined ? { workflows } : {})
  }
}

/** Strict runtime parser for workflow update commands. */
export const parseUpdatePromptWorkflowDomainCommand = (
  value: unknown
): UpdatePromptWorkflowDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 5 ||
    typeof record.contentId !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.fallbackTitle !== 'string' ||
    parseIsoSecondTimestamp(record.modifiedAt) === null ||
    typeof record.workflowText !== 'string'
  ) {
    return null
  }
  return {
    contentId: record.contentId,
    title: record.title,
    fallbackTitle: record.fallbackTitle,
    modifiedAt: record.modifiedAt as string,
    workflowText: record.workflowText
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
  if (!promptCollection || promptCollection.kind === 'workflow' || existingPrompt ||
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
    ...(command.workflows !== undefined || promptCollection.kind === 'routine' ? { workflows: command.workflows ?? null } : {}),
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

/** Plans creation of one workflow and its synchronized collection entry. */
export const planCreatePromptWorkflowDomainMutation: DomainPlanner<
  CreatePromptWorkflowDomainCommand
> = (state, command) => {
  /** Workflow collection that will own the new content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Existing entity occupying the requested stable workflow ID. */
  const existingWorkflow = state.get('promptWorkflow', command.contentId)
  /** Collection and workflow targets returned for creation conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptCollection', id: command.promptCollectionId },
    { entityType: 'promptWorkflow', id: command.contentId }
  ]
  if (!promptCollection || promptCollection.kind !== 'workflow' || existingWorkflow) {
    return createConflict('Workflow creation conflict', targets)
  }

  /** Collision-free title fields for the new workflow. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getOrderedMarkdownContentIds(promptCollection, 'workflow'),
    lookupPrompt: (workflowId) => state.get('promptWorkflow', workflowId),
    promptId: command.contentId,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title,
    defaultFallbackTitle: DEFAULT_PROMPT_WORKFLOW_FALLBACK_TITLE
  })
  /** Initial workflow data before category placement synchronization. */
  const workflow: PromptWorkflowPersisted = {
    id: command.contentId,
    ...titleFields,
    createdAt: command.createdAt,
    modifiedAt: command.createdAt,
    workflowText: command.workflowText,
    status: PromptWorkflowStatus.Active
  }

  try {
    /** Validated workflow data and category order for the requested placement. */
    const placement = placeMarkdownContentInCategoryOrder(
      promptCollection.statusFolders.active.categoryOrder,
      workflow,
      promptWorkflowEntryRef(command.contentId),
      command.categoryId,
      command.previousEntryId
    )
    return [
      {
        type: 'update',
        entityType: 'promptCollection',
        id: command.promptCollectionId,
        recipe: (draft) => {
          if (draft.kind === 'workflow') draft.statusFolders.active.categoryOrder = placement.categoryOrder
        }
      },
      {
        type: 'insert',
        entityType: 'promptWorkflow',
        id: command.contentId,
        data: placement.content
      }
    ]
  } catch {
    return createConflict('Workflow creation conflict', targets)
  }
}

/** Builds a planner conflict with a unique authoritative target set. */
const createConflict = (reason: string, targets: DomainTarget[]): DomainMutationConflict => ({
  status: 'conflict',
  reason,
  targets
})

/** Returns the ordered reference corresponding to a prompt or workflow channel. */
const createContentEntryRef = (
  kind: PromptCollectionContentKind,
  contentId: string
): CollectionContentEntry =>
  kind === 'prompt' ? promptEntryRef(contentId) : promptWorkflowEntryRef(contentId)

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

/** Reads one prompt or workflow projection from shared domain state. */
const getMarkdownContent = (
  state: DomainState,
  kind: PromptCollectionContentKind,
  contentId: string
): MarkdownContentDomainProjection | undefined =>
  kind === 'prompt'
    ? state.get('prompt', contentId)
    : state.get('promptWorkflow', contentId)

/** Finds the collection that owns one prompt or workflow. */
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

/** Creates a prompt- or workflow-specific shared deletion planner. */
const createDeletePlanner = (
  kind: PromptCollectionContentKind
): DomainPlanner<DeleteMarkdownContentDomainCommand> => (state, command) => {
  /** Requested collection that should own the deleted content. */
  const promptCollection = state.get('promptCollection', command.promptCollectionId)
  /** Requested prompt or workflow projection. */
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
      entityType: kind === 'prompt' ? 'prompt' : 'promptWorkflow',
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
      entityType: kind === 'prompt' ? 'prompt' : 'promptWorkflow',
      id: command.contentId
    } as DomainChange
  ]
}

/** Plans prompt deletion and optional editor UI-state cleanup. */
export const planPromptDelete = createDeletePlanner('prompt')

/** Plans workflow deletion and optional editor UI-state cleanup. */
export const planPromptWorkflowDelete = createDeletePlanner('workflow')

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
        if (command.workflows === undefined) delete draft.workflows
        else draft.workflows = command.workflows
      }
    }
  ]
}

/** Plans one complete editable workflow replacement. */
export const planPromptWorkflowUpdate: DomainPlanner<UpdatePromptWorkflowDomainCommand> = (
  state,
  command
) => {
  /** Workflow selected by the update command. */
  const workflow = state.get('promptWorkflow', command.contentId)
  /** collection owning the workflow and its filename-collision group. */
  const owner = findMarkdownContentOwner(state, 'workflow', command.contentId)
  /** Stable workflow target returned for missing-content conflicts. */
  const targets: DomainTarget[] = [
    { entityType: 'promptWorkflow', id: command.contentId }
  ]
  if (!workflow || !owner || !('workflowText' in workflow)) {
    return createConflict('Workflow update conflict', targets)
  }
  /** Collision-free title fields resolved against authoritative sibling state. */
  const titleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getPromptStatusFolderContentIds(
      owner,
      getPromptStatusFolderDefinition(workflow.status ?? PromptWorkflowStatus.Active).id
    ),
    lookupPrompt: (workflowId) => state.get('promptWorkflow', workflowId),
    promptId: command.contentId,
    currentTitle: workflow.title,
    currentFallbackTitle: command.fallbackTitle,
    nextTitle: command.title,
    defaultFallbackTitle: DEFAULT_PROMPT_WORKFLOW_FALLBACK_TITLE
  })
  return [
    {
      type: 'update',
      entityType: 'promptWorkflow',
      id: command.contentId,
      recipe: (draft) => {
        Object.assign(draft, {
          ...titleFields,
          modifiedAt: command.modifiedAt,
          workflowText: command.workflowText
        })
      }
    }
  ]
}
