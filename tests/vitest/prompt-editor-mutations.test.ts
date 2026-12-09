import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptFull, PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'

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
  setPromptInstructionSets,
  setPromptText,
  setPromptTitle
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  setPromptInstructionSetText,
  setPromptInstructionSetTitle
} from '@renderer/data/UiState/client-state/PromptInstructionSetClientStateMutations.svelte.ts'

/** Stable prompt edited through the renamed canonical setter APIs. */
const PROMPT_ID = 'prompt-editor-mutation'
/** Stable instruction set edited through the renamed canonical setter APIs. */
const INSTRUCTION_SET_ID = 'instruction-set-editor-mutation'
/** Editor measurement supplied to prompt and instruction set text setters. */
const MEASUREMENT = { measuredHeightPx: 100, widthPx: 500, devicePixelRatio: 1 }

describe('prompt editor mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    promptsCollection.utils.deleteAuthoritative(PROMPT_ID)
    promptInstructionSetsCollection.utils.deleteAuthoritative(INSTRUCTION_SET_ID)
    promptCollectionsCollection.utils.deleteAuthoritative('prompt-editor-root')
    promptCollectionsCollection.utils.deleteAuthoritative('instruction-set-editor-root')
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
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: INSTRUCTION_SET_ID,
      revision: 1,
      data: createPromptInstructionSetFull({
        id: INSTRUCTION_SET_ID,
        title: 'Original Instruction Set',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: '2026-08-28T11:00:00.000Z',
        instructionSetText: 'Original instruction set text.'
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
      id: 'instruction-set-editor-root',
      revision: 1,
      data: {
        id: 'instruction-set-editor-root',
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
    setPromptInstructionSets(PROMPT_ID, [{ id: INSTRUCTION_SET_ID }])
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })

    expect(prompt).toMatchObject({
      title: 'Updated Prompt',
      promptText: 'Updated prompt text.',
      instructionSets: [{ id: INSTRUCTION_SET_ID }]
    })
    expect(promptClientState).toEqual({ id: PROMPT_ID, isEdited: true })
  })

  it('updates canonical instruction set fields while keeping client state marker-only', () => {
    /** Mutable canonical instruction set receiving the optimistic setter recipes. */
    const instructionSet = structuredClone(promptInstructionSetsCollection.get(INSTRUCTION_SET_ID)!)
    /** Marker-only instruction set client state receiving the shared edited latch. */
    const instructionSetClientState = { id: INSTRUCTION_SET_ID, isEdited: false }
    /** Optimistic collections used to apply each registered instruction set setter recipe. */
    const collections = {
      promptInstructionSet: {
        update: (_id: string, update: (draft: typeof instructionSet) => void) => update(instructionSet)
      },
      promptInstructionSetClientState: {
        update: (_id: string, update: (clientState: typeof instructionSetClientState) => void) =>
          update(instructionSetClientState)
      }
    }

    setPromptInstructionSetTitle(INSTRUCTION_SET_ID, 'Updated Instruction Set')
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: INSTRUCTION_SET_ID,
      revision: 2,
      data: createPromptInstructionSetFull({
        id: INSTRUCTION_SET_ID,
        title: 'Updated Instruction Set',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: instructionSet.modifiedAt,
        instructionSetText: 'Original instruction set text.'
      })
    })
    setPromptInstructionSetText(INSTRUCTION_SET_ID, 'Updated instruction set text.', MEASUREMENT)
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })

    expect(instructionSet).toMatchObject({
      title: 'Updated Instruction Set',
      instructionSetText: 'Updated instruction set text.'
    })
    expect(instructionSetClientState).toEqual({ id: INSTRUCTION_SET_ID, isEdited: true })
  })
})
