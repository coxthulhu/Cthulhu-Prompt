import type { PromptInstructionSetCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { createPromptInstructionSetSummary } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { loadLibraryByPath } from '@renderer/data/Queries/LibraryQuery'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { createDefaultLibraryUiState } from '@shared/domain/ui-state/UiState'
import { loadPromptCollectionInitial } from '@renderer/data/Queries/PromptCollectionQuery'
import { promptInstructionSetClientStateCollection } from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { upsertPromptInstructionSetClientStates } from '@renderer/data/UiState/client-state/PromptInstructionSetClientStateMutations.svelte.ts'

const ipcInvokeWithPayload = vi.hoisted(() => vi.fn())

vi.mock('@renderer/data/IpcFramework/IpcRequestInvoke', () => ({
  ipcInvokeWithPayload
}))

describe('instruction set renderer loading', () => {
  beforeEach(() => {
    promptInstructionSetsCollection.utils.deleteAuthoritative('renderer-instruction-set')
    if (promptInstructionSetClientStateCollection.has('renderer-instruction-set')) {
      promptInstructionSetClientStateCollection.delete('renderer-instruction-set')
    }
    promptCollectionsCollection.utils.deleteAuthoritative('renderer-instruction-set-collection')
    if (promptCollectionClientStateCollection.has('renderer-instruction-set-collection')) {
      promptCollectionClientStateCollection.delete('renderer-instruction-set-collection')
    }
  })

  it('stores full library instruction sets and instruction set edit markers in the renderer', async () => {
    ipcInvokeWithPayload.mockResolvedValue({
      success: true,
      libraryUiState: {
        id: 'renderer-instruction-set-library', revision: 1,
        data: createDefaultLibraryUiState('renderer-instruction-set-library')
      },
      library: {
        id: 'renderer-instruction-set-library',
        revision: 0,
        data: {
          id: 'renderer-instruction-set-library',
          libraryPath: 'C:\\Instruction Sets',
          libraryName: 'Instruction Sets',
          /** Existing fixtures start without user favorites. */
          projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection', id: 'renderer-instruction-set-collection' }] }]
        }
      },
      promptCollections: [
        {
          id: 'renderer-instruction-set-collection',
          revision: 0,
          data: {
            id: 'renderer-instruction-set-collection',
            kind: 'instructionSet',
            folderName: 'Instruction Sets',
            displayName: 'Instruction Sets',
            entries: [{ kind: 'instructionSet', id: 'renderer-instruction-set' }],
            statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
              categories: [
                {
                  categoryId: null,
                  entries: [{ kind: 'instructionSet', id: 'renderer-instruction-set' }]
                }
              ]
            } } }),
            settings: {
              collectionDescription: 'Instruction set description'
            }
          }
        }
      ],
      prompts: [],
      categories: [],
      notes: [],
      attachedNoteUiStates: [],
      promptInstructionSets: [
        {
          id: 'renderer-instruction-set',
          revision: 0,
          data: {
            id: 'renderer-instruction-set',
            title: 'Renderer Instruction Set',
            fallbackTitle: '',
            createdAt: '2026-07-22T11:00:00.000Z',
            modifiedAt: '2026-07-22T12:00:00.000Z',
            instructionSetText: 'Review [[PROMPT_TEXT]].'
          }
        }
      ]
    })

    await loadLibraryByPath('C:\\Instruction Sets\\Instruction Sets.cthulhuprompt')

    expect(libraryUiStateCollection.utils.getAuthoritativeRevision('renderer-instruction-set-library')).toBe(1)
    expect(promptInstructionSetsCollection.get('renderer-instruction-set')).toMatchObject({
      id: 'renderer-instruction-set',
      title: 'Renderer Instruction Set',
      fallbackTitle: '',
      modifiedAt: '2026-07-22T12:00:00.000Z',
      instructionSetText: 'Review [[PROMPT_TEXT]].',
      loadingState: 'full'
    })
    expect(promptInstructionSetClientStateCollection.get('renderer-instruction-set')).toMatchObject({
      id: 'renderer-instruction-set',
      isEdited: false
    })
    expect(promptInstructionSetClientStateCollection.get('renderer-instruction-set')).not.toHaveProperty(
      'instructionSetText'
    )
    expect(promptCollectionClientStateCollection.get('renderer-instruction-set-collection')).toMatchObject({
      id: 'renderer-instruction-set-collection',
      hasLoadedInitialData: false
    })
    expect(promptCollectionClientStateCollection.get('renderer-instruction-set-collection')).not.toHaveProperty(
      'settings'
    )
    expect(promptCollectionsCollection.get('renderer-instruction-set-collection')?.settings.collectionDescription).toBe(
      'Instruction set description'
    )

    promptCollectionClientStateCollection.update('renderer-instruction-set-collection', (clientState) => {
      clientState.hasLoadedInitialData = true
    })
    await loadLibraryByPath('C:\\Instruction Sets\\Instruction Sets.cthulhuprompt')
    expect(promptCollectionClientStateCollection.get('renderer-instruction-set-collection')).toMatchObject({
      hasLoadedInitialData: true
    })
  })

  it('replaces an instruction set summary while preserving its edited marker', async () => {
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'renderer-instruction-set-collection',
      revision: 0,
      data: {
        id: 'renderer-instruction-set-collection',
        kind: 'instructionSet',
        folderName: 'Instruction Sets',
        displayName: 'Instruction Sets',
        entries: [{ kind: 'instructionSet', id: 'renderer-instruction-set' }],
        statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
          categories: [
            {
              categoryId: null,
              entries: [{ kind: 'instructionSet', id: 'renderer-instruction-set' }]
            }
          ]
        } } }),
        settings: { collectionDescription: 'Instruction set description' }
      } as PromptInstructionSetCollection
    })
    const summary = {
      id: 'renderer-instruction-set',
      title: 'Renderer Instruction Set',
      fallbackTitle: '',
      modifiedAt: '2026-07-22T12:00:00.000Z'
    }
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: summary.id,
      revision: 0,
      data: createPromptInstructionSetSummary(summary)
    })
    upsertPromptInstructionSetClientStates([summary])
    promptInstructionSetClientStateCollection.update(summary.id, (clientState) => {
      clientState.isEdited = true
    })
    expect(promptInstructionSetsCollection.get(summary.id)?.loadingState).toBe('summary')

    ipcInvokeWithPayload.mockResolvedValue({
      success: true,
      promptCollections: [
        {
          id: 'renderer-instruction-set-collection',
          revision: 0,
          data: {
            id: 'renderer-instruction-set-collection',
            kind: 'instructionSet',
            folderName: 'Instruction Sets',
            displayName: 'Instruction Sets',
            entries: [{ kind: 'instructionSet', id: 'renderer-instruction-set' }],
            statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
              categories: [
                {
                  categoryId: null,
                  entries: [{ kind: 'instructionSet', id: 'renderer-instruction-set' }]
                }
              ]
            } } }),
            settings: { collectionDescription: 'Instruction set description' }
          }
        }
      ],
      prompts: [],
      categories: [],
      notes: [],
      attachedNoteUiStates: [],
      promptInstructionSets: [
        {
          id: 'renderer-instruction-set',
          revision: 0,
          data: {
            id: 'renderer-instruction-set',
            title: 'Renderer Instruction Set',
            fallbackTitle: '',
            createdAt: '2026-07-22T11:00:00.000Z',
            modifiedAt: '2026-07-22T12:00:00.000Z',
            instructionSetText: 'Review {{change}}.'
          }
        }
      ]
    })

    await loadPromptCollectionInitial('renderer-instruction-set-library', 'renderer-instruction-set-collection')

    expect(ipcInvokeWithPayload).toHaveBeenCalledWith('load-prompt-collection-initial', {
      libraryId: 'renderer-instruction-set-library',
      promptCollectionId: 'renderer-instruction-set-collection'
    })

    expect(promptInstructionSetsCollection.get('renderer-instruction-set')).toMatchObject({
      loadingState: 'full',
      instructionSetText: 'Review {{change}}.'
    })
    expect(promptInstructionSetClientStateCollection.get('renderer-instruction-set')).toMatchObject({
      id: 'renderer-instruction-set',
      isEdited: true
    })
    expect(promptInstructionSetClientStateCollection.get('renderer-instruction-set')).not.toHaveProperty(
      'title'
    )
    expect(promptCollectionClientStateCollection.get('renderer-instruction-set-collection')).toMatchObject({
      id: 'renderer-instruction-set-collection',
      hasLoadedInitialData: true
    })
  })
})
