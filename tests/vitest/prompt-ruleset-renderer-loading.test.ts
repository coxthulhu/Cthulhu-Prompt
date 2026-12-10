import type { PromptRulesetCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import { createPromptRulesetSummary } from '@shared/domain/prompt-ruleset/PromptRuleset'
import { loadLibraryByPath } from '@renderer/data/Queries/LibraryQuery'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { createDefaultLibraryUiState } from '@shared/domain/ui-state/UiState'
import { loadPromptCollectionInitial } from '@renderer/data/Queries/PromptCollectionQuery'
import { promptRulesetClientStateCollection } from '@renderer/data/Collections/PromptRulesetClientStateCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { upsertPromptRulesetClientStates } from '@renderer/data/UiState/client-state/PromptRulesetClientStateMutations.svelte.ts'

const ipcInvokeWithPayload = vi.hoisted(() => vi.fn())

vi.mock('@renderer/data/IpcFramework/IpcRequestInvoke', () => ({
  ipcInvokeWithPayload
}))

describe('ruleset renderer loading', () => {
  beforeEach(() => {
    promptRulesetsCollection.utils.deleteAuthoritative('renderer-ruleset')
    if (promptRulesetClientStateCollection.has('renderer-ruleset')) {
      promptRulesetClientStateCollection.delete('renderer-ruleset')
    }
    promptCollectionsCollection.utils.deleteAuthoritative('renderer-ruleset-collection')
    if (promptCollectionClientStateCollection.has('renderer-ruleset-collection')) {
      promptCollectionClientStateCollection.delete('renderer-ruleset-collection')
    }
  })

  it('stores full library rulesets and ruleset edit markers in the renderer', async () => {
    ipcInvokeWithPayload.mockResolvedValue({
      success: true,
      libraryUiState: {
        id: 'renderer-ruleset-library', revision: 1,
        data: createDefaultLibraryUiState('renderer-ruleset-library')
      },
      library: {
        id: 'renderer-ruleset-library',
        revision: 0,
        data: {
          id: 'renderer-ruleset-library',
          libraryPath: 'C:\\Rulesets',
          libraryName: 'Rulesets',
          /** Existing fixtures start without user favorites. */
          projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection', id: 'renderer-ruleset-collection' }] }]
        }
      },
      promptCollections: [
        {
          id: 'renderer-ruleset-collection',
          revision: 0,
          data: {
            id: 'renderer-ruleset-collection',
            kind: 'ruleset',
            folderName: 'Rulesets',
            displayName: 'Rulesets',
            entries: [{ kind: 'ruleset', id: 'renderer-ruleset' }],
            statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
              categories: [
                {
                  categoryId: null,
                  entries: [{ kind: 'ruleset', id: 'renderer-ruleset' }]
                }
              ]
            } } }),
            settings: {
              collectionDescription: 'Ruleset description'
            }
          }
        }
      ],
      prompts: [],
      categories: [],
      notes: [],
      attachedNoteUiStates: [],
      promptRulesets: [
        {
          id: 'renderer-ruleset',
          revision: 0,
          data: {
            id: 'renderer-ruleset',
            title: 'Renderer Ruleset',
            fallbackTitle: '',
            createdAt: '2026-07-22T11:00:00.000Z',
            modifiedAt: '2026-07-22T12:00:00.000Z',
            rulesetText: 'Review [[PROMPT_TEXT]].'
          }
        }
      ]
    })

    await loadLibraryByPath('C:\\Rulesets\\Rulesets.cthulhuprompt')

    expect(libraryUiStateCollection.utils.getAuthoritativeRevision('renderer-ruleset-library')).toBe(1)
    expect(promptRulesetsCollection.get('renderer-ruleset')).toMatchObject({
      id: 'renderer-ruleset',
      title: 'Renderer Ruleset',
      fallbackTitle: '',
      modifiedAt: '2026-07-22T12:00:00.000Z',
      rulesetText: 'Review [[PROMPT_TEXT]].',
      loadingState: 'full'
    })
    expect(promptRulesetClientStateCollection.get('renderer-ruleset')).toMatchObject({
      id: 'renderer-ruleset',
      isEdited: false
    })
    expect(promptRulesetClientStateCollection.get('renderer-ruleset')).not.toHaveProperty(
      'rulesetText'
    )
    expect(promptCollectionClientStateCollection.get('renderer-ruleset-collection')).toMatchObject({
      id: 'renderer-ruleset-collection',
      hasLoadedInitialData: false
    })
    expect(promptCollectionClientStateCollection.get('renderer-ruleset-collection')).not.toHaveProperty(
      'settings'
    )
    expect(promptCollectionsCollection.get('renderer-ruleset-collection')?.settings.collectionDescription).toBe(
      'Ruleset description'
    )

    promptCollectionClientStateCollection.update('renderer-ruleset-collection', (clientState) => {
      clientState.hasLoadedInitialData = true
    })
    await loadLibraryByPath('C:\\Rulesets\\Rulesets.cthulhuprompt')
    expect(promptCollectionClientStateCollection.get('renderer-ruleset-collection')).toMatchObject({
      hasLoadedInitialData: true
    })
  })

  it('replaces a ruleset summary while preserving its edited marker', async () => {
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'renderer-ruleset-collection',
      revision: 0,
      data: {
        id: 'renderer-ruleset-collection',
        kind: 'ruleset',
        folderName: 'Rulesets',
        displayName: 'Rulesets',
        entries: [{ kind: 'ruleset', id: 'renderer-ruleset' }],
        statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
          categories: [
            {
              categoryId: null,
              entries: [{ kind: 'ruleset', id: 'renderer-ruleset' }]
            }
          ]
        } } }),
        settings: { collectionDescription: 'Ruleset description' }
      } as PromptRulesetCollection
    })
    const summary = {
      id: 'renderer-ruleset',
      title: 'Renderer Ruleset',
      fallbackTitle: '',
      modifiedAt: '2026-07-22T12:00:00.000Z'
    }
    promptRulesetsCollection.utils.upsertAuthoritative({
      id: summary.id,
      revision: 0,
      data: createPromptRulesetSummary(summary)
    })
    upsertPromptRulesetClientStates([summary])
    promptRulesetClientStateCollection.update(summary.id, (clientState) => {
      clientState.isEdited = true
    })
    expect(promptRulesetsCollection.get(summary.id)?.loadingState).toBe('summary')

    ipcInvokeWithPayload.mockResolvedValue({
      success: true,
      promptCollections: [
        {
          id: 'renderer-ruleset-collection',
          revision: 0,
          data: {
            id: 'renderer-ruleset-collection',
            kind: 'ruleset',
            folderName: 'Rulesets',
            displayName: 'Rulesets',
            entries: [{ kind: 'ruleset', id: 'renderer-ruleset' }],
            statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
              categories: [
                {
                  categoryId: null,
                  entries: [{ kind: 'ruleset', id: 'renderer-ruleset' }]
                }
              ]
            } } }),
            settings: { collectionDescription: 'Ruleset description' }
          }
        }
      ],
      prompts: [],
      categories: [],
      notes: [],
      attachedNoteUiStates: [],
      promptRulesets: [
        {
          id: 'renderer-ruleset',
          revision: 0,
          data: {
            id: 'renderer-ruleset',
            title: 'Renderer Ruleset',
            fallbackTitle: '',
            createdAt: '2026-07-22T11:00:00.000Z',
            modifiedAt: '2026-07-22T12:00:00.000Z',
            rulesetText: 'Review {{change}}.'
          }
        }
      ]
    })

    await loadPromptCollectionInitial('renderer-ruleset-library', 'renderer-ruleset-collection')

    expect(ipcInvokeWithPayload).toHaveBeenCalledWith('load-prompt-collection-initial', {
      libraryId: 'renderer-ruleset-library',
      promptCollectionId: 'renderer-ruleset-collection'
    })

    expect(promptRulesetsCollection.get('renderer-ruleset')).toMatchObject({
      loadingState: 'full',
      rulesetText: 'Review {{change}}.'
    })
    expect(promptRulesetClientStateCollection.get('renderer-ruleset')).toMatchObject({
      id: 'renderer-ruleset',
      isEdited: true
    })
    expect(promptRulesetClientStateCollection.get('renderer-ruleset')).not.toHaveProperty(
      'title'
    )
    expect(promptCollectionClientStateCollection.get('renderer-ruleset-collection')).toMatchObject({
      id: 'renderer-ruleset-collection',
      hasLoadedInitialData: true
    })
  })
})
