import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptFull, PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptWorkflowFull } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'

/** Paced mutation spy exposing authoritative editor update recipes. */
const mutatePacedRevisionUpdateTransaction = vi.hoisted(() => vi.fn())
/** Stable transaction identity returned by the paced mutation mock. */
const pacedTransaction = {}

vi.mock('@renderer/data/IpcFramework/RevisionCollections', () => ({
  mutatePacedRevisionUpdateTransaction,
  runRevisionMutation: vi.fn(),
  submitPacedUpdateTransactionAndWait: vi.fn()
}))

import {
  setPromptWorkflows,
  setPromptText,
  setPromptTitle
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  setPromptWorkflowText,
  setPromptWorkflowTitle
} from '@renderer/data/UiState/client-state/PromptWorkflowClientStateMutations.svelte.ts'

/** Stable prompt edited through the renamed canonical setter APIs. */
const PROMPT_ID = 'prompt-editor-mutation'
/** Stable workflow edited through the renamed canonical setter APIs. */
const WORKFLOW_ID = 'workflow-editor-mutation'
/** Editor measurement supplied to prompt and workflow text setters. */
const MEASUREMENT = { measuredHeightPx: 100, widthPx: 500, devicePixelRatio: 1 }

describe('prompt editor mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    promptsCollection.utils.deleteAuthoritative(PROMPT_ID)
    promptWorkflowsCollection.utils.deleteAuthoritative(WORKFLOW_ID)
    promptCollectionsCollection.utils.deleteAuthoritative('prompt-editor-root')
    promptCollectionsCollection.utils.deleteAuthoritative('workflow-editor-root')
    mutatePacedRevisionUpdateTransaction.mockReturnValue(pacedTransaction)
    promptsCollection.utils.upsertAuthoritative({
      id: PROMPT_ID,
      revision: 1,
      data: createPromptFull({
        id: PROMPT_ID,
        title: 'Original Prompt',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: '2026-08-28T11:00:00.000Z',
        promptText: 'Original prompt text.',
        status: PromptStatus.Todo
      })
    })
    promptWorkflowsCollection.utils.upsertAuthoritative({
      id: WORKFLOW_ID,
      revision: 1,
      data: createPromptWorkflowFull({
        id: WORKFLOW_ID,
        title: 'Original Workflow',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: '2026-08-28T11:00:00.000Z',
        workflowText: 'Original workflow text.'
      })
    })
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'prompt-editor-root',
      revision: 1,
      data: {
        id: 'prompt-editor-root',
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
      id: 'workflow-editor-root',
      revision: 1,
      data: {
        id: 'workflow-editor-root',
        kind: 'workflow',
        folderName: 'Workflows',
        displayName: 'Workflows',
        statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
          categories: [
            { categoryId: null, entries: [{ kind: 'workflow', id: WORKFLOW_ID }] }
          ]
        } } }),
        settings: { collectionDescription: null }
      }
    })
  })

  it('updates canonical prompt fields while keeping client state marker-only', () => {
    /** Mutable canonical prompt receiving the optimistic setter recipes. */
    const prompt = structuredClone(promptsCollection.get(PROMPT_ID)!)
    /** Marker-only prompt client state receiving the shared edited latch. */
    const promptClientState = { id: PROMPT_ID, isEdited: false }
    /** Optimistic collections used to apply each registered prompt setter recipe. */
    const collections = {
      prompt: {
        update: (_id: string, update: (draft: typeof prompt) => void) => update(prompt)
      },
      promptClientState: {
        update: (_id: string, update: (clientState: typeof promptClientState) => void) =>
          update(promptClientState)
      }
    }

    setPromptTitle(PROMPT_ID, 'Updated Prompt')
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })
    promptsCollection.utils.upsertAuthoritative({
      id: PROMPT_ID,
      revision: 2,
      data: createPromptFull({
        id: PROMPT_ID,
        title: 'Updated Prompt',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: prompt.modifiedAt,
        promptText: 'Original prompt text.',
        status: PromptStatus.Todo
      })
    })
    setPromptText(PROMPT_ID, 'Updated prompt text.', MEASUREMENT)
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })
    promptsCollection.utils.upsertAuthoritative({
      id: PROMPT_ID,
      revision: 3,
      data: createPromptFull({
        id: PROMPT_ID,
        title: 'Updated Prompt',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: prompt.modifiedAt,
        promptText: 'Updated prompt text.',
        status: PromptStatus.Todo
      })
    })
    setPromptWorkflows(PROMPT_ID, [{ id: WORKFLOW_ID }])
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })

    expect(prompt).toMatchObject({
      title: 'Updated Prompt',
      promptText: 'Updated prompt text.',
      workflows: [{ id: WORKFLOW_ID }]
    })
    expect(promptClientState).toEqual({ id: PROMPT_ID, isEdited: true })
  })

  it('updates canonical workflow fields while keeping client state marker-only', () => {
    /** Mutable canonical workflow receiving the optimistic setter recipes. */
    const workflow = structuredClone(promptWorkflowsCollection.get(WORKFLOW_ID)!)
    /** Marker-only workflow client state receiving the shared edited latch. */
    const workflowClientState = { id: WORKFLOW_ID, isEdited: false }
    /** Optimistic collections used to apply each registered workflow setter recipe. */
    const collections = {
      promptWorkflow: {
        update: (_id: string, update: (draft: typeof workflow) => void) => update(workflow)
      },
      promptWorkflowClientState: {
        update: (_id: string, update: (clientState: typeof workflowClientState) => void) =>
          update(workflowClientState)
      }
    }

    setPromptWorkflowTitle(WORKFLOW_ID, 'Updated Workflow')
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })
    promptWorkflowsCollection.utils.upsertAuthoritative({
      id: WORKFLOW_ID,
      revision: 2,
      data: createPromptWorkflowFull({
        id: WORKFLOW_ID,
        title: 'Updated Workflow',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: workflow.modifiedAt,
        workflowText: 'Original workflow text.'
      })
    })
    setPromptWorkflowText(WORKFLOW_ID, 'Updated workflow text.', MEASUREMENT)
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })

    expect(workflow).toMatchObject({
      title: 'Updated Workflow',
      workflowText: 'Updated workflow text.'
    })
    expect(workflowClientState).toEqual({ id: WORKFLOW_ID, isEdited: true })
  })
})
