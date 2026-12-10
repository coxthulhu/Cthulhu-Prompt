import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { createAttachedNote } from '@renderer/data/Mutations/NoteMutations'
import { promptClientStateCollection } from '@renderer/data/Collections/PromptClientStateCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptInstructionSetClientStateCollection } from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import {
  SYSTEM_SETTINGS_CLIENT_STATE_ID,
  systemSettingsClientStateCollection
} from '@renderer/data/Collections/SystemSettingsClientStateCollection'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import {
  mutatePacedRendererDomainMutation,
  runImmediateRendererDomainMutation
} from '@renderer/data/IpcFramework/RendererDomainMutation'
import { submitAllPacedUpdateTransactionsAndWait } from '@renderer/data/IpcFramework/RevisionCollections'
import {
  setPromptInstructionSets,
  setPromptText,
  setPromptTitle
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  setPromptInstructionSetText,
  setPromptInstructionSetTitle
} from '@renderer/data/UiState/client-state/PromptInstructionSetClientStateMutations.svelte.ts'
import { mutateSystemSettingsClientStateWithAutosave } from '@renderer/data/UiState/autosave/SystemSettingsAutosave.svelte.ts'
import type { DomainPlanner } from '@shared/domain/DomainChanges'
import type {
  UpdatePromptDomainCommand,
  UpdatePromptInstructionSetDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { createPromptFull, PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { DEFAULT_SYSTEM_SETTINGS, SYSTEM_SETTINGS_ID } from '@shared/domain/settings/SystemSettings'
import {
  clearPromptEditorMeasuredHeight,
  lookupPromptEditorMeasuredHeight,
  recordPromptEditorMeasuredHeight
} from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Stable category and local-state ID used by executable renderer framework tests. */
const CATEGORY_ID = 'renderer-domain-framework'
/** Stable prompt ID used to verify authoritative editor cache reconciliation. */
const PROMPT_ID = 'renderer-domain-prompt'
/** Stable instruction set ID used by autosave and reconciliation framework tests. */
const INSTRUCTION_SET_ID = 'renderer-domain-instruction-set'
/** Prompt-collection ID establishing prompt ownership for shared update planning. */
const PROMPT_COLLECTION_ID = 'renderer-domain-prompt-collection'
/** Instruction-set-collection ID establishing instruction set ownership for shared update planning. */
const INSTRUCTION_SET_COLLECTION_ID = 'renderer-domain-instruction-set-collection'
/** Absent prompt-collection UI-state ID used to verify optional renderer deletion. */
const OPTIONAL_UI_STATE_ID = 'renderer-domain-library:absent-category'
/** Editor measurement reused for prompt and instruction set autosave assertions. */
const EDITOR_MEASUREMENT = {
  measuredHeightPx: 100,
  widthPx: 500,
  devicePixelRatio: 1
}

/** Command that assigns one category display name. */
type RenameTestCommand = { displayName: string }

/** Shared test planner producing one recipe-based category update. */
const planRenameCategory: DomainPlanner<RenameTestCommand> = (_state, command) => [
  {
    type: 'update',
    entityType: 'category',
    id: CATEGORY_ID,
    recipe: (draft) => {
      draft.displayName = command.displayName
    }
  }
]

/** Shared test planner combining a required update with idempotent UI-state cleanup. */
const planRenameCategoryWithOptionalDelete: DomainPlanner<RenameTestCommand> = (
  _state,
  command
) => [
  {
    type: 'update',
    entityType: 'category',
    id: CATEGORY_ID,
    recipe: (draft) => {
      draft.displayName = command.displayName
    }
  },
  {
    type: 'delete',
    entityType: 'attachedNoteUiState',
    id: OPTIONAL_UI_STATE_ID
  }
]

/** Shared test planner deleting the category while its optimistic record disappears. */
const planDeleteCategory: DomainPlanner<Record<string, never>> = () => [
  { type: 'delete', entityType: 'category', id: CATEGORY_ID }
]

/** Shared test planner deleting optional prompt-collection state that is not loaded. */
const planDeleteAbsentUiState: DomainPlanner<Record<string, never>> = () => [
  {
    type: 'delete',
    entityType: 'attachedNoteUiState',
    id: OPTIONAL_UI_STATE_ID
  }
]

/** Creates one generic successful category snapshot response. */
const createSuccessResponse = (revision: number, displayName: string) => ({
  success: true as const,
  payload: {
    snapshots: [
      {
        entityType: 'category' as const,
        id: CATEGORY_ID,
        revision,
        data: { id: CATEGORY_ID, displayName, shortDescription: null, initialPromptText: '' }
      }
    ]
  }
})

/** Runs one category mutation with a renderer-only edited-state change. */
const runCategoryDomainMutation = async (displayName: string): Promise<void> =>
  await runImmediateRendererDomainMutation({
    mutation: { command: { displayName }, plan: planRenameCategory },
    ipc: { channel: 'test-renderer-domain' },
    renderer: {
      mutate: ({ collections }) => {
        collections.promptClientState.update(CATEGORY_ID, (draft) => {
          draft.isEdited = true
        })
      }
    }
  })

/** Applies one paced category rename through the generic renderer domain framework. */
const mutatePacedCategoryDomainMutation = (
  displayName: string,
  debounceMs: number,
  validateBeforeEnqueue?: () => boolean
): void =>
  mutatePacedRendererDomainMutation({
    mutation: { command: { displayName }, plan: planRenameCategory },
    ipc: { channel: 'test-renderer-domain-paced' },
    renderer: {
      mutate: ({ collections }) => {
        collections.promptClientState.update(CATEGORY_ID, (draft) => {
          draft.isEdited = true
        })
      }
    },
    pacing: {
      target: { entityType: 'category', id: CATEGORY_ID },
      debounceMs,
      validateBeforeEnqueue
    }
  })

describe('renderer domain mutation framework', () => {
  beforeEach(() => {
    notesCollection.utils.deleteAuthoritative('new-note')
    attachedNoteUiStateCollection.utils.deleteAuthoritative('note-library:new-note')
    libraryCollection.utils.deleteAuthoritative('note-library')
    categoryCollection.utils.deleteAuthoritative(CATEGORY_ID)
    if (promptClientStateCollection.has(CATEGORY_ID)) {
      promptClientStateCollection.delete(CATEGORY_ID)
    }
    if (promptClientStateCollection.has(PROMPT_ID)) {
      promptClientStateCollection.delete(PROMPT_ID)
    }
    if (promptInstructionSetClientStateCollection.has(INSTRUCTION_SET_ID)) {
      promptInstructionSetClientStateCollection.delete(INSTRUCTION_SET_ID)
    }
    if (systemSettingsClientStateCollection.has(SYSTEM_SETTINGS_CLIENT_STATE_ID)) {
      systemSettingsClientStateCollection.delete(SYSTEM_SETTINGS_CLIENT_STATE_ID)
    }
    promptsCollection.utils.deleteAuthoritative(PROMPT_ID)
    promptInstructionSetsCollection.utils.deleteAuthoritative(INSTRUCTION_SET_ID)
    promptCollectionsCollection.utils.deleteAuthoritative(PROMPT_COLLECTION_ID)
    promptCollectionsCollection.utils.deleteAuthoritative(INSTRUCTION_SET_COLLECTION_ID)
    systemSettingsCollection.utils.deleteAuthoritative(SYSTEM_SETTINGS_ID)
    clearPromptEditorMeasuredHeight(PROMPT_ID)
    clearPromptEditorMeasuredHeight(INSTRUCTION_SET_ID)
    categoryCollection.utils.upsertAuthoritative({
      id: CATEGORY_ID,
      revision: 1,
      data: {
        id: CATEGORY_ID,
        displayName: 'Initial',
        shortDescription: null,
        initialPromptText: ''
      }
    })
    promptClientStateCollection.insert({ id: CATEGORY_ID, isEdited: false })
  })

  afterEach(async () => {
    await submitAllPacedUpdateTransactionsAndWait()
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reveals a newly created note before persistence and rolls back the whole creation on failure', async () => {
    const owner = createPromptFull({ id: PROMPT_ID, title: 'Owner', fallbackTitle: '', promptText: '',
      createdAt: '2026-10-27T12:00:00Z', modifiedAt: '2026-10-27T12:00:00Z', status: PromptStatus.Todo })
    promptsCollection.utils.upsertAuthoritative({ id: PROMPT_ID, revision: 1, data: owner })
    promptCollectionsCollection.utils.upsertAuthoritative({ id: PROMPT_COLLECTION_ID, revision: 1, data: {
      id: PROMPT_COLLECTION_ID, kind: 'prompt', folderName: 'Content', displayName: 'Content',
      settings: { collectionDescription: null },
      statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
        categories: [{ categoryId: null, entries: [{ kind: 'prompt', id: PROMPT_ID }] }]
      } } })
    } })
    libraryCollection.utils.upsertAuthoritative({ id: 'note-library', revision: 1, data: {
      id: 'note-library', libraryPath: 'C:\\Library', libraryName: 'Library', lastOpenedAt: null,
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection', id: PROMPT_COLLECTION_ID }] }]
    } })
    let rejectSave!: (error: Error) => void
    const invoke = vi.fn(() => new Promise((_resolve, reject) => { rejectSave = reject }))
    vi.stubGlobal('window', { ipcClientId: 'renderer-domain-client', electron: { ipcRenderer: { invoke } } })
    const pending = createAttachedNote('prompt', PROMPT_ID, 'new-note')
    const rejected = expect(pending).rejects.toThrow('Creation failed')
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce())
    expect(promptsCollection.get(PROMPT_ID)?.attachedNoteId).toBe('new-note')
    expect(notesCollection.get('new-note')).toMatchObject({ kind: 'attached', noteText: '' })
    expect(attachedNoteUiStateCollection.get('note-library:new-note')?.visible).toBe(true)
    expect(invoke).toHaveBeenCalledWith('create-attached-note', expect.objectContaining({
      payload: expect.objectContaining({ expectations: expect.arrayContaining([
        { entityType: 'note', id: 'new-note', expected: 'absent' },
        { entityType: 'attachedNoteUiState', id: 'note-library:new-note', expected: 'absent' }
      ]) })
    }))
    rejectSave(new Error('Creation failed'))
    await rejected
    expect(promptsCollection.get(PROMPT_ID)).toMatchObject(owner)
    expect(promptsCollection.get(PROMPT_ID)?.attachedNoteId).toBeUndefined()
    expect(notesCollection.has('new-note')).toBe(false)
    expect(attachedNoteUiStateCollection.has('note-library:new-note')).toBe(false)
  })

  it('accepts renderer-only state after success and sends current target revisions', async () => {
    /** Touched client-state acceptance performed automatically by the revision framework. */
    const touchedAcceptSpy = vi.spyOn(promptClientStateCollection.utils, 'acceptMutations')
    /** Untouched client-state collection that must not be accepted speculatively. */
    const untouchedAcceptSpy = vi.spyOn(
      promptInstructionSetClientStateCollection.utils,
      'acceptMutations'
    )
    /** IPC invoke spy returning authoritative success. */
    const invoke = vi.fn().mockResolvedValue(createSuccessResponse(2, 'Successful'))
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await runCategoryDomainMutation('Successful')

    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Successful')
    expect(promptClientStateCollection.get(CATEGORY_ID)?.isEdited).toBe(true)
    expect(touchedAcceptSpy).toHaveBeenCalledOnce()
    expect(untouchedAcceptSpy).not.toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledWith(
      'test-renderer-domain',
      expect.objectContaining({
        payload: expect.objectContaining({
          expectations: [
            {
              entityType: 'category',
              id: CATEGORY_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        })
      })
    )
  })

  it('builds delete expectations from authoritative presence after optimistic removal', async () => {
    /** IPC invoke spy returning authoritative category deletion. */
    const invoke = vi.fn().mockResolvedValue({
      success: true,
      payload: {
        snapshots: [{ entityType: 'category', id: CATEGORY_ID, deleted: true }]
      }
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await runImmediateRendererDomainMutation({
      mutation: { command: {}, plan: planDeleteCategory },
      ipc: { channel: 'test-authoritative-delete-expectation' },
      renderer: {}
    })

    expect(invoke).toHaveBeenCalledWith(
      'test-authoritative-delete-expectation',
      expect.objectContaining({
        payload: expect.objectContaining({
          expectations: [
            {
              entityType: 'category',
              id: CATEGORY_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        })
      })
    )
  })

  it('skips absent renderer records for optional domain deletes', async () => {
    /** IPC invoke spy returning authoritative absence for the optional record. */
    const invoke = vi.fn().mockResolvedValue({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'attachedNoteUiState',
            id: OPTIONAL_UI_STATE_ID,
            deleted: true
          }
        ]
      }
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await runImmediateRendererDomainMutation({
      mutation: {
        command: {},
        plan: planDeleteAbsentUiState
      },
      ipc: { channel: 'test-optional-renderer-delete' },
      renderer: {}
    })

    expect(invoke).not.toHaveBeenCalled()
  })

  it('applies conflict truth and rolls back renderer-only state', async () => {
    /** IPC invoke spy returning authoritative conflict truth. */
    const invoke = vi.fn().mockResolvedValue({
      success: false,
      conflict: true,
      payload: createSuccessResponse(2, 'Server').payload
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await expect(runCategoryDomainMutation('Optimistic')).rejects.toThrow(
      'Domain mutation conflict on test-renderer-domain'
    )
    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Server')
    expect(promptClientStateCollection.get(CATEGORY_ID)?.isEdited).toBe(false)
  })

  it('clears cached editor measurements when authoritative prompt text differs', async () => {
    promptsCollection.utils.upsertAuthoritative({
      id: PROMPT_ID,
      revision: 1,
      data: createPromptFull({
        id: PROMPT_ID,
        title: 'Prompt',
        fallbackTitle: '',
        createdAt: '2026-08-30T10:00:00Z',
        modifiedAt: '2026-08-30T11:00:00Z',
        promptText: 'Local text.',
        status: PromptStatus.Todo
      })
    })
    recordPromptEditorMeasuredHeight(
      PROMPT_ID,
      { measuredHeightPx: 100, widthPx: 500, devicePixelRatio: 1 },
      true
    )
    /** Prompt update planner used to route one authoritative text snapshot. */
    const planPromptText: DomainPlanner<{ promptText: string }> = (_state, command) => [
      {
        type: 'update',
        entityType: 'prompt',
        id: PROMPT_ID,
        recipe: (draft) => {
          Object.assign(draft, { promptText: command.promptText })
        }
      }
    ]
    /** IPC response whose authoritative text differs from the optimistic command. */
    const invoke = vi.fn().mockResolvedValue({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'prompt',
            id: PROMPT_ID,
            revision: 2,
            data: {
              id: PROMPT_ID,
              title: 'Prompt',
              fallbackTitle: '',
              createdAt: '2026-08-30T10:00:00Z',
              modifiedAt: '2026-08-30T12:00:00Z',
              promptText: 'Server text.',
              status: PromptStatus.Todo
            }
          }
        ]
      }
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await runImmediateRendererDomainMutation({
      mutation: { command: { promptText: 'Optimistic text.' }, plan: planPromptText },
      ipc: { channel: 'test-renderer-prompt-reconcile' },
      renderer: {}
    })

    expect(lookupPromptEditorMeasuredHeight(PROMPT_ID, 500, 1)).toBeNull()
    expect(promptsCollection.get(PROMPT_ID)).toMatchObject({ promptText: 'Server text.' })
  })

  it('merges prompt and instruction set editor fields into their latest paced commands', async () => {
    promptsCollection.utils.upsertAuthoritative({
      id: PROMPT_ID,
      revision: 1,
      data: createPromptFull({
        id: PROMPT_ID,
        title: 'Original Prompt',
        fallbackTitle: '',
        createdAt: '2026-08-30T10:00:00Z',
        modifiedAt: '2026-08-30T11:00:00Z',
        promptText: 'Original prompt text.',
        status: PromptStatus.Todo
      })
    })
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: INSTRUCTION_SET_ID,
      revision: 1,
      data: createPromptInstructionSetFull({
        id: INSTRUCTION_SET_ID,
        title: 'Original Instruction Set',
        fallbackTitle: '',
        createdAt: '2026-08-30T10:00:00Z',
        modifiedAt: '2026-08-30T11:00:00Z',
        instructionSetText: 'Original instruction set text.'
      })
    })
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: PROMPT_COLLECTION_ID,
      revision: 1,
      data: {
        id: PROMPT_COLLECTION_ID,
        kind: 'prompt',
        folderName: 'Prompts',
        displayName: 'Prompts',
        statusFolders: createPromptStatusFolderLayouts({
          categoryOrders: {
            [PromptStatusFolderId.Active]: {
              categories: [{ categoryId: null, entries: [{ kind: 'prompt', id: PROMPT_ID }] }]
            }
          }
        }),
        settings: { collectionDescription: null }
      }
    })
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: INSTRUCTION_SET_COLLECTION_ID,
      revision: 1,
      data: {
        id: INSTRUCTION_SET_COLLECTION_ID,
        kind: 'instructionSet',
        folderName: 'Instruction Sets',
        displayName: 'Instruction Sets',
        statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
          categories: [
            { categoryId: null, entries: [{ kind: 'instructionSet', id: INSTRUCTION_SET_ID }] }
          ]
        } } }),
        settings: { collectionDescription: null }
      }
    })
    promptClientStateCollection.insert({ id: PROMPT_ID, isEdited: false })
    promptInstructionSetClientStateCollection.insert({ id: INSTRUCTION_SET_ID, isEdited: false })
    /** IPC implementation echoing each complete editor replacement as authoritative truth. */
    const invoke = vi.fn(
      async (
        channel: string,
        request: { payload: { command: UpdatePromptDomainCommand | UpdatePromptInstructionSetDomainCommand } }
      ) => {
        if (channel === 'update-prompt') {
          /** Latest merged prompt command persisted by the paced transaction. */
          const command = request.payload.command as UpdatePromptDomainCommand
          return {
            success: true,
            payload: {
              snapshots: [
                {
                  entityType: 'prompt',
                  id: PROMPT_ID,
                  revision: 2,
                  data: {
                    id: PROMPT_ID,
                    title: command.title,
                    fallbackTitle: command.fallbackTitle,
                    createdAt: '2026-08-30T10:00:00Z',
                    modifiedAt: command.modifiedAt,
                    promptText: command.promptText,
                    ...(command.instructionSets !== undefined ? { instructionSets: command.instructionSets } : {}),
                    status: PromptStatus.Todo
                  }
                }
              ]
            }
          }
        }
        /** Latest merged instruction set command persisted by the paced transaction. */
        const command = request.payload.command as UpdatePromptInstructionSetDomainCommand
        return {
          success: true,
          payload: {
            snapshots: [
              {
                entityType: 'promptInstructionSet',
                id: INSTRUCTION_SET_ID,
                revision: 2,
                data: {
                  id: INSTRUCTION_SET_ID,
                  title: command.title,
                  fallbackTitle: command.fallbackTitle,
                  createdAt: '2026-08-30T10:00:00Z',
                  modifiedAt: command.modifiedAt,
                  instructionSetText: command.instructionSetText
                }
              }
            ]
          }
        }
      }
    )
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    setPromptTitle(PROMPT_ID, 'Updated Prompt')
    setPromptText(PROMPT_ID, 'Updated prompt text.', EDITOR_MEASUREMENT)
    setPromptInstructionSets(PROMPT_ID, [{ id: INSTRUCTION_SET_ID }])
    setPromptInstructionSetTitle(INSTRUCTION_SET_ID, 'Updated Instruction Set')
    setPromptInstructionSetText(INSTRUCTION_SET_ID, 'Updated instruction set text.', EDITOR_MEASUREMENT)
    await submitAllPacedUpdateTransactionsAndWait()

    expect(invoke).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenCalledWith(
      'update-prompt',
      expect.objectContaining({
        payload: expect.objectContaining({
          command: expect.objectContaining({
            contentId: PROMPT_ID,
            title: 'Updated Prompt',
            promptText: 'Updated prompt text.',
            instructionSets: [{ id: INSTRUCTION_SET_ID }]
          }),
          expectations: [
            {
              entityType: 'prompt',
              id: PROMPT_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        })
      })
    )
    expect(invoke).toHaveBeenCalledWith(
      'update-prompt-instruction-set',
      expect.objectContaining({
        payload: expect.objectContaining({
          command: expect.objectContaining({
            contentId: INSTRUCTION_SET_ID,
            title: 'Updated Instruction Set',
            instructionSetText: 'Updated instruction set text.'
          }),
          expectations: [
            {
              entityType: 'promptInstructionSet',
              id: INSTRUCTION_SET_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        })
      })
    )
    expect(promptClientStateCollection.get(PROMPT_ID)?.isEdited).toBe(true)
    expect(promptInstructionSetClientStateCollection.get(INSTRUCTION_SET_ID)?.isEdited).toBe(true)
    expect(lookupPromptEditorMeasuredHeight(PROMPT_ID, 500, 1)).toBe(100)
    expect(lookupPromptEditorMeasuredHeight(INSTRUCTION_SET_ID, 500, 1)).toBe(100)
  })

  it('clears cached editor measurements when authoritative instruction set text differs', async () => {
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: INSTRUCTION_SET_ID,
      revision: 1,
      data: createPromptInstructionSetFull({
        id: INSTRUCTION_SET_ID,
        title: 'Instruction Set',
        fallbackTitle: '',
        createdAt: '2026-08-30T10:00:00Z',
        modifiedAt: '2026-08-30T11:00:00Z',
        instructionSetText: 'Local text.'
      })
    })
    recordPromptEditorMeasuredHeight(INSTRUCTION_SET_ID, EDITOR_MEASUREMENT, true)
    /** Instruction set update planner used to route one authoritative text snapshot. */
    const planInstructionSetText: DomainPlanner<{ instructionSetText: string }> = (_state, command) => [
      {
        type: 'update',
        entityType: 'promptInstructionSet',
        id: INSTRUCTION_SET_ID,
        recipe: (draft) => {
          Object.assign(draft, { instructionSetText: command.instructionSetText })
        }
      }
    ]
    /** IPC response whose authoritative instruction set text differs from the optimistic command. */
    const invoke = vi.fn().mockResolvedValue({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'promptInstructionSet',
            id: INSTRUCTION_SET_ID,
            revision: 2,
            data: {
              id: INSTRUCTION_SET_ID,
              title: 'Instruction Set',
              fallbackTitle: '',
              createdAt: '2026-08-30T10:00:00Z',
              modifiedAt: '2026-08-30T12:00:00Z',
              instructionSetText: 'Server text.'
            }
          }
        ]
      }
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await runImmediateRendererDomainMutation({
      mutation: { command: { instructionSetText: 'Optimistic text.' }, plan: planInstructionSetText },
      ipc: { channel: 'test-renderer-instruction-set-reconcile' },
      renderer: {}
    })

    expect(lookupPromptEditorMeasuredHeight(INSTRUCTION_SET_ID, 500, 1)).toBeNull()
    expect(promptInstructionSetsCollection.get(INSTRUCTION_SET_ID)).toMatchObject({
      instructionSetText: 'Server text.'
    })
  })

  it('persists the latest valid system-settings form through one paced command', async () => {
    systemSettingsCollection.utils.upsertAuthoritative({
      id: SYSTEM_SETTINGS_ID,
      revision: 1,
      data: { ...DEFAULT_SYSTEM_SETTINGS }
    })
    systemSettingsClientStateCollection.insert({
      id: SYSTEM_SETTINGS_CLIENT_STATE_ID,
      promptFontSizeInput: '16',
      promptEditorMinLinesInput: '2',
      promptEditorMaxLinesInput: '35',
      attachedNoteReservedLinesInput: '10',
      showLineNumbers: true,
      /** Default creation focus included in the complete settings record. */
      newPromptFocus: 'editor' as const,
      /** Automatic updates default to enabled in complete settings records. */
      automaticUpdates: true,
      updateChannel: 'stable'
    })
    /** IPC implementation returning the latest valid settings command as authoritative truth. */
    const invoke = vi.fn(
      async (_channel: string, request: { payload: { command: typeof DEFAULT_SYSTEM_SETTINGS } }) => ({
        success: true,
        payload: {
          snapshots: [
            {
              entityType: 'systemSettings',
              id: SYSTEM_SETTINGS_ID,
              revision: 2,
              data: request.payload.command
            }
          ]
        }
      })
    )
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    mutateSystemSettingsClientStateWithAutosave((clientState) => {
      clientState.promptFontSizeInput = 'invalid'
    })
    await submitAllPacedUpdateTransactionsAndWait()
    expect(invoke).not.toHaveBeenCalled()

    mutateSystemSettingsClientStateWithAutosave((clientState) => {
      clientState.promptFontSizeInput = '20'
    })
    mutateSystemSettingsClientStateWithAutosave((clientState) => {
      clientState.showLineNumbers = false
    })
    await submitAllPacedUpdateTransactionsAndWait()

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith(
      'update-system-settings',
      expect.objectContaining({
        payload: {
          command: {
            promptFontSize: 20,
            promptEditorMinLines: 2,
            promptEditorMaxLines: 35,
            attachedNoteReservedLines: 10,
            showLineNumbers: false,
            /** Default creation focus included in the complete settings record. */
            newPromptFocus: 'editor' as const,
            /** Automatic updates default to enabled in complete settings records. */
            automaticUpdates: true,
            updateChannel: 'stable'
          },
          expectations: [
            {
              entityType: 'systemSettings',
              id: SYSTEM_SETTINGS_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        }
      })
    )
    expect(systemSettingsCollection.get(SYSTEM_SETTINGS_ID)).toMatchObject({
      promptFontSize: 20,
      promptEditorMinLines: 2,
      promptEditorMaxLines: 35,
      attachedNoteReservedLines: 10,
      showLineNumbers: false,
      /** Default creation focus included in the complete settings record. */
      newPromptFocus: 'editor' as const,
      /** Automatic updates default to enabled in complete settings records. */
      automaticUpdates: true,
      updateChannel: 'stable'
    })
    expect(systemSettingsClientStateCollection.get(SYSTEM_SETTINGS_CLIENT_STATE_ID)).toMatchObject({
      id: SYSTEM_SETTINGS_CLIENT_STATE_ID,
      promptFontSizeInput: '20',
      promptEditorMinLinesInput: '2',
      promptEditorMaxLinesInput: '35',
      attachedNoteReservedLinesInput: '10',
      showLineNumbers: false,
      /** Default creation focus included in the complete settings record. */
      newPromptFocus: 'editor' as const,
      /** Automatic updates default to enabled in complete settings records. */
      automaticUpdates: true,
      updateChannel: 'stable'
    })
  })

  it('captures expectations after earlier queued mutations settle', async () => {
    /** Resolver that holds the first IPC response while a second mutation is queued. */
    let releaseFirstResponse: (() => void) | undefined
    /** Promise gate controlling the first queued IPC response. */
    const firstResponseGate = new Promise<void>((resolve) => {
      releaseFirstResponse = resolve
    })
    /** Captured domain request payloads in actual IPC send order. */
    const requests: Array<{ payload: { expectations: Array<{ revision: number }> } }> = []
    /** IPC implementation returning monotonically revised authoritative snapshots. */
    const invoke = vi.fn(async (_channel: string, request: typeof requests[number]) => {
      requests.push(request)
      if (requests.length === 1) {
        await firstResponseGate
        return createSuccessResponse(2, 'First')
      }
      return createSuccessResponse(3, 'Second')
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    /** First immediate mutation currently holding the renderer global queue. */
    const firstMutation = runCategoryDomainMutation('First')
    /** Second immediate mutation queued while the first IPC response is pending. */
    const secondMutation = runCategoryDomainMutation('Second')
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    releaseFirstResponse?.()
    await Promise.all([firstMutation, secondMutation])

    expect(requests.map((request) => request.payload.expectations[0]!.revision)).toEqual([1, 2])
    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Second')
  })

  it('uses collection policy to omit idempotent delete expectations', async () => {
    /** IPC invocation used to inspect collection-derived expectations. */
    const invoke = vi.fn().mockResolvedValue(createSuccessResponse(2, 'Unchecked'))
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    await runImmediateRendererDomainMutation({
      mutation: {
        command: { displayName: 'Unchecked' },
        plan: planRenameCategoryWithOptionalDelete
      },
      ipc: { channel: 'test-renderer-domain' },
      renderer: {}
    })

    expect(invoke).toHaveBeenCalledWith(
      'test-renderer-domain',
      expect.objectContaining({
        payload: expect.objectContaining({
          expectations: [
            {
              entityType: 'category',
              id: CATEGORY_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        })
      })
    )
  })

  it('merges same-target paced edits, resets debounce, and persists only the latest command', async () => {
    vi.useFakeTimers()
    /** IPC invocation returning the authoritative value from the replacement command. */
    const invoke = vi.fn(
      async (_channel: string, request: { payload: { command: RenameTestCommand } }) =>
        createSuccessResponse(2, request.payload.command.displayName)
    )
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    mutatePacedCategoryDomainMutation('First paced value', 200)
    vi.advanceTimersByTime(150)
    mutatePacedCategoryDomainMutation('Latest paced value', 200)

    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Latest paced value')
    expect(promptClientStateCollection.get(CATEGORY_ID)?.isEdited).toBe(true)
    vi.advanceTimersByTime(199)
    await Promise.resolve()
    expect(invoke).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    await submitAllPacedUpdateTransactionsAndWait()

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith(
      'test-renderer-domain-paced',
      expect.objectContaining({
        payload: expect.objectContaining({
          command: { displayName: 'Latest paced value' },
          expectations: [
            {
              entityType: 'category',
              id: CATEGORY_ID,
              expected: 'revision',
              revision: 1
            }
          ]
        })
      })
    )
    expect(promptClientStateCollection.get(CATEGORY_ID)?.isEdited).toBe(true)
  })

  it('keeps an invalid paced domain mutation pending until its latest edit validates', async () => {
    vi.useFakeTimers()
    /** Current validation state read immediately before paced persistence enqueue. */
    let isValid = false
    /** IPC invocation used to prove invalid input is not persisted. */
    const invoke = vi.fn().mockResolvedValue(createSuccessResponse(2, 'Valid'))
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    mutatePacedCategoryDomainMutation('Invalid', 200, () => isValid)
    vi.advanceTimersByTime(200)
    await submitAllPacedUpdateTransactionsAndWait()
    expect(invoke).not.toHaveBeenCalled()

    isValid = true
    mutatePacedCategoryDomainMutation('Valid', 200, () => isValid)
    vi.advanceTimersByTime(200)
    await submitAllPacedUpdateTransactionsAndWait()

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({ command: { displayName: 'Valid' } })
      })
    )
  })

  it('rejects paced plans that do not modify exactly their declared target', () => {
    /** Empty plan violating the requirement that one authoritative entity be edited. */
    const planNoChanges: DomainPlanner<RenameTestCommand> = () => []
    /** Single change aimed at an entity other than the declared pacing target. */
    const planDifferentTarget: DomainPlanner<RenameTestCommand> = (_state, command) => [
      {
        type: 'update',
        entityType: 'category',
        id: 'different-category',
        recipe: (draft) => {
          draft.displayName = command.displayName
        }
      }
    ]
    /** Two-target plan violating the requirement that exactly one entity be edited. */
    const planMultipleTargets: DomainPlanner<RenameTestCommand> = (_state, command) => [
      {
        type: 'update',
        entityType: 'category',
        id: CATEGORY_ID,
        recipe: (draft) => {
          draft.displayName = command.displayName
        }
      },
      {
        type: 'update',
        entityType: 'category',
        id: 'additional-category',
        recipe: (draft) => {
          draft.displayName = command.displayName
        }
      }
    ]
    /** Shared mutation options used to exercise plan-target validation. */
    const createOptions = (plan: DomainPlanner<RenameTestCommand>) => ({
      mutation: { command: { displayName: 'Rejected' }, plan },
      ipc: { channel: 'test-renderer-domain-paced' },
      renderer: {},
      pacing: {
        target: { entityType: 'category' as const, id: CATEGORY_ID },
        debounceMs: 200
      }
    })

    expect(() => mutatePacedRendererDomainMutation(createOptions(planNoChanges))).toThrow(
      `Paced domain mutation must modify exactly its declared target category:${CATEGORY_ID}`
    )
    expect(() => mutatePacedRendererDomainMutation(createOptions(planDifferentTarget))).toThrow(
      `Paced domain mutation must modify exactly its declared target category:${CATEGORY_ID}`
    )
    expect(() => mutatePacedRendererDomainMutation(createOptions(planMultipleTargets))).toThrow(
      `Paced domain mutation must modify exactly its declared target category:${CATEGORY_ID}`
    )
  })

  it('flushes a matching paced domain mutation before an immediate domain mutation', async () => {
    /** Commands captured in their actual renderer persistence order. */
    const commands: RenameTestCommand[] = []
    /** IPC implementation producing sequential authoritative revisions. */
    const invoke = vi.fn(
      async (_channel: string, request: { payload: { command: RenameTestCommand } }) => {
        commands.push(request.payload.command)
        return createSuccessResponse(commands.length + 1, request.payload.command.displayName)
      }
    )
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    mutatePacedCategoryDomainMutation('Paced', 10_000)
    await runCategoryDomainMutation('Immediate')

    expect(commands).toEqual([{ displayName: 'Paced' }, { displayName: 'Immediate' }])
    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Immediate')
  })

  it('applies paced conflict truth and rolls back merged renderer-only state', async () => {
    /** IPC conflict returning authoritative category truth. */
    const invoke = vi.fn().mockResolvedValue({
      success: false,
      conflict: true,
      payload: createSuccessResponse(2, 'Server').payload
    })
    vi.stubGlobal('window', {
      ipcClientId: 'renderer-domain-client',
      electron: { ipcRenderer: { invoke } }
    })

    mutatePacedCategoryDomainMutation('First optimistic', 10_000)
    mutatePacedCategoryDomainMutation('Latest optimistic', 10_000)
    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Latest optimistic')
    expect(promptClientStateCollection.get(CATEGORY_ID)?.isEdited).toBe(true)

    await submitAllPacedUpdateTransactionsAndWait()

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(categoryCollection.get(CATEGORY_ID)?.displayName).toBe('Server')
    expect(promptClientStateCollection.get(CATEGORY_ID)?.isEdited).toBe(false)
  })
})
