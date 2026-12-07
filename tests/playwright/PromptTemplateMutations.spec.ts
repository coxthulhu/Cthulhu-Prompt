import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { PromptTemplateStatus } from '@shared/domain/prompt-template/PromptTemplate'
import { PromptStatus } from '../../src/shared/domain/prompt/Prompt'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createDeterministicId } from '../fixtures/FixtureIds'
import {
  createLibraryWithTemplateCollections
} from '../fixtures/LibraryFixtures'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/template-mutations'
/** The file-backed fixture derives the library ID from its root path. */
const LIBRARY_ID = createDeterministicId(LIBRARY_PATH)
const SOURCE_COLLECTION_ID = 'template-source'
const DESTINATION_COLLECTION_ID = 'template-destination'

describe('Prompt template mutations', () => {
  test('creates, updates, moves, and deletes a template through IPC', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(
      createLibraryWithTemplateCollections(LIBRARY_PATH, [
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
            requestId: `test-template-${ipcChannel}-${Date.now()}-${Math.random()}`,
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
    const templateId = 'ipc-template'
    const createResult = await invoke('create-prompt-template', {
      command: {
        promptCollectionId: SOURCE_COLLECTION_ID,
        contentId: templateId,
        title: '',
        fallbackTitle: '',
        templateText: 'Initial {{value}}.',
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
          entityType: 'promptTemplate',
          id: templateId,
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
            entityType: 'promptTemplate',
            id: templateId,
            data: expect.objectContaining({
              title: '',
              fallbackTitle: 'New Template',
              templateText: 'Initial {{value}}.'
            })
          })
        ])
      }
    })
    /** Created template snapshot returned by the generic domain response. */
    const createdTemplate = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptTemplate' && snapshot.id === templateId
    )
    /** Source collection snapshot after template creation. */
    const createdSourceCollection = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptCollection' && snapshot.id === SOURCE_COLLECTION_ID
    )
    expect(createdTemplate.data.status).toBe(PromptTemplateStatus.Active)
    expect(
      (await readRecord(electronApp, 'promptTemplate', templateId))?.templateText
    ).toContain('Initial {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'template', id: templateId }] }
      ]
    })

    const updateResult = await invoke('update-prompt-template', {
      command: {
        contentId: createdTemplate.id,
        title: 'Renamed Template',
        fallbackTitle: '',
        modifiedAt: '2026-07-24T12:00:00Z',
        templateText: 'Updated {{value}}.'
      },
      expectations: [
        {
          entityType: 'promptTemplate',
          id: createdTemplate.id,
          expected: 'revision',
          revision: createdTemplate.revision
        }
      ]
    })

    expect(updateResult).toMatchObject({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'promptTemplate',
            id: createdTemplate.id,
            data: {
              title: 'Renamed Template',
              fallbackTitle: '',
              templateText: 'Updated {{value}}.'
            }
          }
        ]
      }
    })
    /** Updated template snapshot returned by the single-target domain response. */
    const updatedTemplate = updateResult.payload.snapshots[0]

    expect(
      (await readRecord(electronApp, 'promptTemplate', templateId))?.templateText
    ).toContain('Updated {{value}}.')

    /** Complete template destination accepted by the shared prompt-location channel. */
    const locationCommand = {
      kind: 'template',
      sourcePromptCollectionId: SOURCE_COLLECTION_ID,
      promptId: updatedTemplate.id,
      location: { promptCollectionId: DESTINATION_COLLECTION_ID, categoryId: null, previousEntryId: null, status: PromptTemplateStatus.Active },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    /** Invalid kinds, template statuses, and nested fields must fail before persistence. */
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
          entityType: 'promptTemplate',
          id: updatedTemplate.id,
          expected: 'revision',
          revision: updatedTemplate.revision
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
                    entries: [{ kind: 'template', id: 'ipc-template' }]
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
    /** Moved template snapshot returned by the generic domain response. */
    const movedTemplate = moveResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptTemplate' && snapshot.id === templateId
    )

    expect(
      (await readRecord(electronApp, 'promptTemplate', templateId))?.templateText
    ).toContain('Updated {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })
    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'template', id: templateId }] }
      ]
    })

    /** Current session revision participates in atomic editor-state cleanup. */
    const session = await invoke('load-library-ui-state', { libraryId: LIBRARY_ID })
    const deleteResult = await invoke('delete-prompt-template', {
      command: {
        libraryId: LIBRARY_ID,
        promptCollectionId: DESTINATION_COLLECTION_ID,
        contentId: templateId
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
          entityType: 'promptTemplate',
          id: templateId,
          expected: 'revision',
          revision: movedTemplate.revision
        }
      ]
    })

    expect(await readRecord(electronApp, 'promptTemplate', templateId)).toBeNull()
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
          { entityType: 'promptTemplate', id: templateId, deleted: true },
          expect.objectContaining({ entityType: 'libraryUiState', id: LIBRARY_ID })
        ])
      }
    })

    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })

  })
})
