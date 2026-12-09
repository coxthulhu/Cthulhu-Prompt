import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { PromptStatus } from '../../src/shared/domain/prompt/Prompt'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createDeterministicId } from '../fixtures/FixtureIds'
import {
  createLibraryWithInstructionSetCollections
} from '../fixtures/LibraryFixtures'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/instruction-set-mutations'
/** The file-backed fixture derives the library ID from its root path. */
const LIBRARY_ID = createDeterministicId(LIBRARY_PATH)
const SOURCE_COLLECTION_ID = 'instruction-set-source'
const DESTINATION_COLLECTION_ID = 'instruction-set-destination'

describe('Instruction set mutations', () => {
  test('creates, updates, moves, and deletes an instruction set through IPC', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(
      createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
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
            requestId: `test-instruction-set-${ipcChannel}-${Date.now()}-${Math.random()}`,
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
    const instructionSetId = 'ipc-instruction-set'
    const createResult = await invoke('create-prompt-instruction-set', {
      command: {
        promptCollectionId: SOURCE_COLLECTION_ID,
        contentId: instructionSetId,
        title: '',
        fallbackTitle: '',
        instructionSetText: 'Initial {{value}}.',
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
          entityType: 'promptInstructionSet',
          id: instructionSetId,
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
            entityType: 'promptInstructionSet',
            id: instructionSetId,
            data: expect.objectContaining({
              title: '',
              fallbackTitle: 'New Instruction Set',
              instructionSetText: 'Initial {{value}}.'
            })
          })
        ])
      }
    })
    /** Created instruction set snapshot returned by the generic domain response. */
    const createdInstructionSet = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptInstructionSet' && snapshot.id === instructionSetId
    )
    /** Source collection snapshot after instruction set creation. */
    const createdSourceCollection = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptCollection' && snapshot.id === SOURCE_COLLECTION_ID
    )
    expect(createdInstructionSet.data.status).toBe(PromptInstructionSetStatus.Active)
    expect(
      (await readRecord(electronApp, 'promptInstructionSet', instructionSetId))?.instructionSetText
    ).toContain('Initial {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'instructionSet', id: instructionSetId }] }
      ]
    })

    const updateResult = await invoke('update-prompt-instruction-set', {
      command: {
        contentId: createdInstructionSet.id,
        title: 'Renamed Instruction Set',
        fallbackTitle: '',
        modifiedAt: '2026-07-24T12:00:00Z',
        instructionSetText: 'Updated {{value}}.'
      },
      expectations: [
        {
          entityType: 'promptInstructionSet',
          id: createdInstructionSet.id,
          expected: 'revision',
          revision: createdInstructionSet.revision
        }
      ]
    })

    expect(updateResult).toMatchObject({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'promptInstructionSet',
            id: createdInstructionSet.id,
            data: {
              title: 'Renamed Instruction Set',
              fallbackTitle: '',
              instructionSetText: 'Updated {{value}}.'
            }
          }
        ]
      }
    })
    /** Updated instruction set snapshot returned by the single-target domain response. */
    const updatedInstructionSet = updateResult.payload.snapshots[0]

    expect(
      (await readRecord(electronApp, 'promptInstructionSet', instructionSetId))?.instructionSetText
    ).toContain('Updated {{value}}.')

    /** Complete instruction set destination accepted by the shared prompt-location channel. */
    const locationCommand = {
      kind: 'instructionSet',
      sourcePromptCollectionId: SOURCE_COLLECTION_ID,
      promptId: updatedInstructionSet.id,
      location: { promptCollectionId: DESTINATION_COLLECTION_ID, categoryId: null, previousEntryId: null, status: PromptInstructionSetStatus.Active },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    /** Invalid kinds, instruction set statuses, and nested fields must fail before persistence. */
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
          entityType: 'promptInstructionSet',
          id: updatedInstructionSet.id,
          expected: 'revision',
          revision: updatedInstructionSet.revision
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
                    entries: [{ kind: 'instructionSet', id: 'ipc-instruction-set' }]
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
    /** Moved instruction set snapshot returned by the generic domain response. */
    const movedInstructionSet = moveResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptInstructionSet' && snapshot.id === instructionSetId
    )

    expect(
      (await readRecord(electronApp, 'promptInstructionSet', instructionSetId))?.instructionSetText
    ).toContain('Updated {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })
    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'instructionSet', id: instructionSetId }] }
      ]
    })

    /** Current session revision participates in atomic editor-state cleanup. */
    const session = await invoke('load-library-ui-state', { libraryId: LIBRARY_ID })
    const deleteResult = await invoke('delete-prompt-instruction-set', {
      command: {
        libraryId: LIBRARY_ID,
        promptCollectionId: DESTINATION_COLLECTION_ID,
        contentId: instructionSetId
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
          entityType: 'promptInstructionSet',
          id: instructionSetId,
          expected: 'revision',
          revision: movedInstructionSet.revision
        }
      ]
    })

    expect(await readRecord(electronApp, 'promptInstructionSet', instructionSetId)).toBeNull()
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
          { entityType: 'promptInstructionSet', id: instructionSetId, deleted: true },
          expect.objectContaining({ entityType: 'libraryUiState', id: LIBRARY_ID })
        ])
      }
    })

    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })

  })
})
