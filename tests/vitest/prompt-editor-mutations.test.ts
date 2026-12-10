import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptFull, PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptRulesetFull } from '@shared/domain/prompt-ruleset/PromptRuleset'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'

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
  setPromptRulesets,
  setPromptText,
  setPromptTitle
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  setPromptRulesetText,
  setPromptRulesetTitle
} from '@renderer/data/UiState/client-state/PromptRulesetClientStateMutations.svelte.ts'

/** Stable prompt edited through the renamed canonical setter APIs. */
const PROMPT_ID = 'prompt-editor-mutation'
/** Stable ruleset edited through the renamed canonical setter APIs. */
const RULESET_ID = 'ruleset-editor-mutation'
/** Editor measurement supplied to prompt and ruleset text setters. */
const MEASUREMENT = { measuredHeightPx: 100, widthPx: 500, devicePixelRatio: 1 }

describe('prompt editor mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    promptsCollection.utils.deleteAuthoritative(PROMPT_ID)
    promptRulesetsCollection.utils.deleteAuthoritative(RULESET_ID)
    promptCollectionsCollection.utils.deleteAuthoritative('prompt-editor-root')
    promptCollectionsCollection.utils.deleteAuthoritative('ruleset-editor-root')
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
    promptRulesetsCollection.utils.upsertAuthoritative({
      id: RULESET_ID,
      revision: 1,
      data: createPromptRulesetFull({
        id: RULESET_ID,
        title: 'Original Ruleset',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: '2026-08-28T11:00:00.000Z',
        rulesetText: 'Original ruleset text.'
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
      id: 'ruleset-editor-root',
      revision: 1,
      data: {
        id: 'ruleset-editor-root',
        kind: 'ruleset',
        folderName: 'Rulesets',
        displayName: 'Rulesets',
        statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
          categories: [
            { categoryId: null, entries: [{ kind: 'ruleset', id: RULESET_ID }] }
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
    setPromptRulesets(PROMPT_ID, [{ id: RULESET_ID }])
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })

    expect(prompt).toMatchObject({
      title: 'Updated Prompt',
      promptText: 'Updated prompt text.',
      rulesets: [{ id: RULESET_ID }]
    })
    expect(promptClientState).toEqual({ id: PROMPT_ID, isEdited: true })
  })

  it('updates canonical ruleset fields while keeping client state marker-only', () => {
    /** Mutable canonical ruleset receiving the optimistic setter recipes. */
    const ruleset = structuredClone(promptRulesetsCollection.get(RULESET_ID)!)
    /** Marker-only ruleset client state receiving the shared edited latch. */
    const rulesetClientState = { id: RULESET_ID, isEdited: false }
    /** Optimistic collections used to apply each registered ruleset setter recipe. */
    const collections = {
      promptRuleset: {
        update: (_id: string, update: (draft: typeof ruleset) => void) => update(ruleset)
      },
      promptRulesetClientState: {
        update: (_id: string, update: (clientState: typeof rulesetClientState) => void) =>
          update(rulesetClientState)
      }
    }

    setPromptRulesetTitle(RULESET_ID, 'Updated Ruleset')
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })
    promptRulesetsCollection.utils.upsertAuthoritative({
      id: RULESET_ID,
      revision: 2,
      data: createPromptRulesetFull({
        id: RULESET_ID,
        title: 'Updated Ruleset',
        fallbackTitle: '',
        createdAt: '2026-08-28T10:00:00.000Z',
        modifiedAt: ruleset.modifiedAt,
        rulesetText: 'Original ruleset text.'
      })
    })
    setPromptRulesetText(RULESET_ID, 'Updated ruleset text.', MEASUREMENT)
    mutatePacedRevisionUpdateTransaction.mock.calls.at(-1)?.[0].mutateOptimistically({
      collections
    })

    expect(ruleset).toMatchObject({
      title: 'Updated Ruleset',
      rulesetText: 'Updated ruleset text.'
    })
    expect(rulesetClientState).toEqual({ id: RULESET_ID, isEdited: true })
  })
})
