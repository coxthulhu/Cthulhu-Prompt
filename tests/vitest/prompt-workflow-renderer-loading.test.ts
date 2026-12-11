import type { PromptWorkflowCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { createPromptWorkflowSummary } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { loadLibraryByPath } from '@renderer/data/Queries/LibraryQuery'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { loadPromptCollectionInitial } from '@renderer/data/Queries/PromptCollectionQuery'
import { promptWorkflowClientStateCollection } from '@renderer/data/Collections/PromptWorkflowClientStateCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { upsertPromptWorkflowClientStates } from '@renderer/data/UiState/client-state/PromptWorkflowClientStateMutations.svelte.ts'

const ipcInvokeWithPayload = vi.hoisted(() => vi.fn())

vi.mock('@renderer/data/IpcFramework/IpcRequestInvoke', () => ({
  ipcInvokeWithPayload
}))

describe('workflow renderer loading', () => {
  beforeEach(() => {
    promptWorkflowsCollection.utils.deleteAuthoritative('renderer-workflow')
    if (promptWorkflowClientStateCollection.has('renderer-workflow')) {
      promptWorkflowClientStateCollection.delete('renderer-workflow')
    }
    promptCollectionsCollection.utils.deleteAuthoritative('renderer-workflow-collection')
    if (promptCollectionClientStateCollection.has('renderer-workflow-collection')) {
      promptCollectionClientStateCollection.delete('renderer-workflow-collection')
    }
  })

  it('stores full library workflows and workflow edit markers in the renderer', async () => {
    ipcInvokeWithPayload.mockResolvedValue({
      success: true,
      libraryUiState: {
        id: MAIN_WINDOW_ID, revision: 1,
        data: { libraryId: 'renderer-workflow-library', windowId: MAIN_WINDOW_ID, tabIds: [], selectedTabId: 'home' }
      },
      tabs: [], closedCollections: [],
      library: {
        id: 'renderer-workflow-library',
        revision: 0,
        data: {
          id: 'renderer-workflow-library',
          libraryPath: 'C:\\Workflows',
          libraryName: 'Workflows',
          /** Existing fixtures start without user favorites. */
          projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection', id: 'renderer-workflow-collection' }] }]
        }
      },
      promptCollections: [
        {
          id: 'renderer-workflow-collection',
          revision: 0,
          data: {
            id: 'renderer-workflow-collection',
            kind: 'workflow',
            folderName: 'Workflows',
            displayName: 'Workflows',
            entries: [{ kind: 'workflow', id: 'renderer-workflow' }],
            statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
              categories: [
                {
                  categoryId: null,
                  entries: [{ kind: 'workflow', id: 'renderer-workflow' }]
                }
              ]
            } } }),
            settings: {
              collectionDescription: 'Workflow description'
            }
          }
        }
      ],
      prompts: [],
      categories: [],
      notes: [],
      attachedNoteUiStates: [],
      promptWorkflows: [
        {
          id: 'renderer-workflow',
          revision: 0,
          data: {
            id: 'renderer-workflow',
            title: 'Renderer Workflow',
            fallbackTitle: '',
            createdAt: '2026-07-22T11:00:00.000Z',
            modifiedAt: '2026-07-22T12:00:00.000Z',
            workflowText: 'Review [[PROMPT_TEXT]].'
          }
        }
      ]
    })

    await loadLibraryByPath('C:\\Workflows\\Workflows.cthulhuprompt')

    expect(libraryUiStateCollection.utils.getAuthoritativeRevision(MAIN_WINDOW_ID)).toBe(1)
    expect(promptWorkflowsCollection.get('renderer-workflow')).toMatchObject({
      id: 'renderer-workflow',
      title: 'Renderer Workflow',
      fallbackTitle: '',
      modifiedAt: '2026-07-22T12:00:00.000Z',
      workflowText: 'Review [[PROMPT_TEXT]].',
      loadingState: 'full'
    })
    expect(promptWorkflowClientStateCollection.get('renderer-workflow')).toMatchObject({
      id: 'renderer-workflow',
      isEdited: false
    })
    expect(promptWorkflowClientStateCollection.get('renderer-workflow')).not.toHaveProperty(
      'workflowText'
    )
    expect(promptCollectionClientStateCollection.get('renderer-workflow-collection')).toMatchObject({
      id: 'renderer-workflow-collection',
      hasLoadedInitialData: false
    })
    expect(promptCollectionClientStateCollection.get('renderer-workflow-collection')).not.toHaveProperty(
      'settings'
    )
    expect(promptCollectionsCollection.get('renderer-workflow-collection')?.settings.collectionDescription).toBe(
      'Workflow description'
    )

    promptCollectionClientStateCollection.update('renderer-workflow-collection', (clientState) => {
      clientState.hasLoadedInitialData = true
    })
    await loadLibraryByPath('C:\\Workflows\\Workflows.cthulhuprompt')
    expect(promptCollectionClientStateCollection.get('renderer-workflow-collection')).toMatchObject({
      hasLoadedInitialData: true
    })
  })

  it('replaces a workflow summary while preserving its edited marker', async () => {
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'renderer-workflow-collection',
      revision: 0,
      data: {
        id: 'renderer-workflow-collection',
        kind: 'workflow',
        folderName: 'Workflows',
        displayName: 'Workflows',
        entries: [{ kind: 'workflow', id: 'renderer-workflow' }],
        statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
          categories: [
            {
              categoryId: null,
              entries: [{ kind: 'workflow', id: 'renderer-workflow' }]
            }
          ]
        } } }),
        settings: { collectionDescription: 'Workflow description' }
      } as PromptWorkflowCollection
    })
    const summary = {
      id: 'renderer-workflow',
      title: 'Renderer Workflow',
      fallbackTitle: '',
      modifiedAt: '2026-07-22T12:00:00.000Z'
    }
    promptWorkflowsCollection.utils.upsertAuthoritative({
      id: summary.id,
      revision: 0,
      data: createPromptWorkflowSummary(summary)
    })
    upsertPromptWorkflowClientStates([summary])
    promptWorkflowClientStateCollection.update(summary.id, (clientState) => {
      clientState.isEdited = true
    })
    expect(promptWorkflowsCollection.get(summary.id)?.loadingState).toBe('summary')

    ipcInvokeWithPayload.mockResolvedValue({
      success: true,
      promptCollections: [
        {
          id: 'renderer-workflow-collection',
          revision: 0,
          data: {
            id: 'renderer-workflow-collection',
            kind: 'workflow',
            folderName: 'Workflows',
            displayName: 'Workflows',
            entries: [{ kind: 'workflow', id: 'renderer-workflow' }],
            statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
              categories: [
                {
                  categoryId: null,
                  entries: [{ kind: 'workflow', id: 'renderer-workflow' }]
                }
              ]
            } } }),
            settings: { collectionDescription: 'Workflow description' }
          }
        }
      ],
      prompts: [],
      categories: [],
      notes: [],
      attachedNoteUiStates: [],
      promptWorkflows: [
        {
          id: 'renderer-workflow',
          revision: 0,
          data: {
            id: 'renderer-workflow',
            title: 'Renderer Workflow',
            fallbackTitle: '',
            createdAt: '2026-07-22T11:00:00.000Z',
            modifiedAt: '2026-07-22T12:00:00.000Z',
            workflowText: 'Review {{change}}.'
          }
        }
      ]
    })

    await loadPromptCollectionInitial('renderer-workflow-library', 'renderer-workflow-collection')

    expect(ipcInvokeWithPayload).toHaveBeenCalledWith('load-prompt-collection-initial', {
      libraryId: 'renderer-workflow-library',
      promptCollectionId: 'renderer-workflow-collection'
    })

    expect(promptWorkflowsCollection.get('renderer-workflow')).toMatchObject({
      loadingState: 'full',
      workflowText: 'Review {{change}}.'
    })
    expect(promptWorkflowClientStateCollection.get('renderer-workflow')).toMatchObject({
      id: 'renderer-workflow',
      isEdited: true
    })
    expect(promptWorkflowClientStateCollection.get('renderer-workflow')).not.toHaveProperty(
      'title'
    )
    expect(promptCollectionClientStateCollection.get('renderer-workflow-collection')).toMatchObject({
      id: 'renderer-workflow-collection',
      hasLoadedInitialData: true
    })
  })
})
