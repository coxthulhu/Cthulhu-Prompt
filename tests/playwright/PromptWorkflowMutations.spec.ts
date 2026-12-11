import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { PromptStatus } from '../../src/shared/domain/prompt/Prompt'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createDeterministicId } from '../fixtures/FixtureIds'
import {
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/workflow-mutations'
/** The file-backed fixture derives the library ID from its root path. */
const LIBRARY_ID = createDeterministicId(LIBRARY_PATH)
const SOURCE_COLLECTION_ID = 'workflow-source'
const DESTINATION_COLLECTION_ID = 'workflow-destination'

describe('Workflow mutations', () => {
  test('creates, updates, moves, and deletes a workflow through IPC', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(
      createLibraryWithWorkflowCollections(LIBRARY_PATH, [
        {
          folderName: 'Source',
          displayName: 'Source',
          collectionId: SOURCE_COLLECTION_ID
        },
        {
          folderName: 'Destination',
          displayName: 'Destination',
          collectionId: DESTINATION_COLLECTION_ID
        }
      ])
    )
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    await testHelpers.setupLibraryViaUI()

    const invoke = async (channel: string, payload: object) =>
      await mainWindow.evaluate(
        async ({ ipcChannel, ipcPayload }) =>
          await window.electron.ipcRenderer.invoke(ipcChannel, {
            requestId: `test-workflow-${ipcChannel}-${Date.now()}-${Math.random()}`,
            clientId: window.ipcClientId,
            payload: ipcPayload
          }),
        { ipcChannel: channel, ipcPayload: payload }
      )
    const loadCollection = async (promptCollectionId: string) =>
      await invoke('load-prompt-collection-initial', {
        libraryId: LIBRARY_ID,
        promptCollectionId
      })

    const sourceLoad = await loadCollection(SOURCE_COLLECTION_ID)
    const destinationLoad = await loadCollection(DESTINATION_COLLECTION_ID)
    const sourceCollection = sourceLoad.promptCollections.find(
      (collection: { id: string }) => collection.id === SOURCE_COLLECTION_ID
    )
    const destinationCollection = destinationLoad.promptCollections.find(
      (collection: { id: string }) => collection.id === DESTINATION_COLLECTION_ID
    )
    const workflowId = 'ipc-workflow'
    const createResult = await invoke('create-prompt-workflow', {
      command: {
        promptCollectionId: SOURCE_COLLECTION_ID,
        contentId: workflowId,
        title: '',
        fallbackTitle: '',
        workflowText: 'Initial {{value}}.',
        createdAt: '2026-08-30T12:00:00Z',
        previousEntryId: null,
        categoryId: null
      },
      expectations: [
        {
          entityType: 'promptCollection',
          id: SOURCE_COLLECTION_ID,
          expected: 'revision',
          revision: sourceCollection.revision
        },
        {
          entityType: 'promptWorkflow',
          id: workflowId,
          expected: 'absent'
        }
      ]
    })

    expect(createResult).toMatchObject({
      success: true,
      payload: {
        snapshots: expect.arrayContaining([
          expect.objectContaining({ entityType: 'promptCollection', id: SOURCE_COLLECTION_ID }),
          expect.objectContaining({
            entityType: 'promptWorkflow',
            id: workflowId,
            data: expect.objectContaining({
              title: '',
              fallbackTitle: 'New Workflow',
              workflowText: 'Initial {{value}}.'
            })
          })
        ])
      }
    })
    /** Created workflow snapshot returned by the generic domain response. */
    const createdWorkflow = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptWorkflow' && snapshot.id === workflowId
    )
    /** Source collection snapshot after workflow creation. */
    const createdSourceCollection = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptCollection' && snapshot.id === SOURCE_COLLECTION_ID
    )
    expect(createdWorkflow.data.status).toBe(PromptWorkflowStatus.Active)
    expect(
      (await readRecord(electronApp, 'promptWorkflow', workflowId))?.workflowText
    ).toContain('Initial {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'workflow', id: workflowId }] }
      ]
    })

    const updateResult = await invoke('update-prompt-workflow', {
      command: {
        contentId: createdWorkflow.id,
        title: 'Renamed Workflow',
        fallbackTitle: '',
        modifiedAt: '2026-07-24T12:00:00Z',
        workflowText: 'Updated {{value}}.'
      },
      expectations: [
        {
          entityType: 'promptWorkflow',
          id: createdWorkflow.id,
          expected: 'revision',
          revision: createdWorkflow.revision
        }
      ]
    })

    expect(updateResult).toMatchObject({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'promptWorkflow',
            id: createdWorkflow.id,
            data: {
              title: 'Renamed Workflow',
              fallbackTitle: '',
              workflowText: 'Updated {{value}}.'
            }
          }
        ]
      }
    })
    /** Updated workflow snapshot returned by the single-target domain response. */
    const updatedWorkflow = updateResult.payload.snapshots[0]

    expect(
      (await readRecord(electronApp, 'promptWorkflow', workflowId))?.workflowText
    ).toContain('Updated {{value}}.')

    /** Complete workflow destination accepted by the shared prompt-location channel. */
    const locationCommand = {
      kind: 'workflow',
      sourcePromptCollectionId: SOURCE_COLLECTION_ID,
      promptId: updatedWorkflow.id,
      location: { promptCollectionId: DESTINATION_COLLECTION_ID, categoryId: null, previousEntryId: null, status: PromptWorkflowStatus.Active },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    /** Invalid kinds, workflow statuses, and nested fields must fail before persistence. */
    for (const command of [
      { ...locationCommand, kind: 'unknown' },
      ...[PromptStatus.Todo, PromptStatus.InProgress, PromptStatus.Backlog, PromptStatus.Completed].map((status) => ({
        ...locationCommand, location: { ...locationCommand.location, status }
      })),
      { ...locationCommand, location: { ...locationCommand.location, extra: true } },
      { ...locationCommand, location: { ...locationCommand.location, previousEntryId: undefined } }
    ]) {
      expect(await invoke('set-prompt-location', { command, expectations: [] })).toMatchObject({
        success: false, error: 'Invalid request payload'
      })
    }

    const moveResult = await invoke('set-prompt-location', {
      command: locationCommand,
      expectations: [
        {
          entityType: 'promptCollection',
          id: SOURCE_COLLECTION_ID,
          expected: 'revision',
          revision: createdSourceCollection.revision
        },
        {
          entityType: 'promptCollection',
          id: DESTINATION_COLLECTION_ID,
          expected: 'revision',
          revision: destinationCollection.revision
        },
        {
          entityType: 'promptWorkflow',
          id: updatedWorkflow.id,
          expected: 'revision',
          revision: updatedWorkflow.revision
        }
      ]
    })

    expect(moveResult).toMatchObject({
      success: true,
      payload: {
        snapshots: expect.arrayContaining([
          expect.objectContaining({
            entityType: 'promptCollection',
            id: SOURCE_COLLECTION_ID,
            data: expect.objectContaining({
              statusFolders: expect.objectContaining({ active: expect.objectContaining({ categoryOrder: { categories: [{ categoryId: null, entries: [] }] } }) })
            })
          }),
          expect.objectContaining({
            entityType: 'promptCollection',
            id: DESTINATION_COLLECTION_ID,
            data: expect.objectContaining({
              statusFolders: expect.objectContaining({ active: expect.objectContaining({ categoryOrder: {
                categories: [
                  {
                    categoryId: null,
                    entries: [{ kind: 'workflow', id: 'ipc-workflow' }]
                  }
                ]
              } }) })
            })
          })
        ])
      }
    })
    /** Destination collection snapshot returned by the generic domain response. */
    const movedDestinationCollection = moveResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptCollection' && snapshot.id === DESTINATION_COLLECTION_ID
    )
    /** Moved workflow snapshot returned by the generic domain response. */
    const movedWorkflow = moveResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptWorkflow' && snapshot.id === workflowId
    )

    expect(
      (await readRecord(electronApp, 'promptWorkflow', workflowId))?.workflowText
    ).toContain('Updated {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })
    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'workflow', id: workflowId }] }
      ]
    })

    /** Current session revision participates in atomic editor-state cleanup. */
    const session = await invoke('load-library-ui-state', { libraryId: LIBRARY_ID })
    const deleteResult = await invoke('delete-prompt-workflow', {
      command: {
        libraryId: LIBRARY_ID,
        promptCollectionId: DESTINATION_COLLECTION_ID,
        contentId: workflowId
      },
      expectations: [
        { entityType: 'libraryUiState', id: LIBRARY_ID, expected: 'revision', revision: session.libraryUiState.revision },
        {
          entityType: 'promptCollection',
          id: DESTINATION_COLLECTION_ID,
          expected: 'revision',
          revision: movedDestinationCollection.revision
        },
        {
          entityType: 'promptWorkflow',
          id: workflowId,
          expected: 'revision',
          revision: movedWorkflow.revision
        }
      ]
    })

    expect(await readRecord(electronApp, 'promptWorkflow', workflowId)).toBeNull()
    expect(deleteResult).toMatchObject({
      success: true,
      payload: {
        snapshots: expect.arrayContaining([
          expect.objectContaining({
            entityType: 'promptCollection',
            id: DESTINATION_COLLECTION_ID,
            data: expect.objectContaining({
              statusFolders: expect.objectContaining({ active: expect.objectContaining({ categoryOrder: { categories: [{ categoryId: null, entries: [] }] } }) })
            })
          }),
          { entityType: 'promptWorkflow', id: workflowId, deleted: true },
          expect.objectContaining({ entityType: 'libraryUiState', id: LIBRARY_ID })
        ])
      }
    })

    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })

  })
})
