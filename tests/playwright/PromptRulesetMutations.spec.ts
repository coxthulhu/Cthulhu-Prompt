import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { PromptRulesetStatus } from '@shared/domain/prompt-ruleset/PromptRuleset'
import { PromptStatus } from '../../src/shared/domain/prompt/Prompt'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createDeterministicId } from '../fixtures/FixtureIds'
import {
  createLibraryWithRulesetCollections
} from '../fixtures/LibraryFixtures'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/ruleset-mutations'
/** The file-backed fixture derives the library ID from its root path. */
const LIBRARY_ID = createDeterministicId(LIBRARY_PATH)
const SOURCE_COLLECTION_ID = 'ruleset-source'
const DESTINATION_COLLECTION_ID = 'ruleset-destination'

describe('Ruleset mutations', () => {
  test('creates, updates, moves, and deletes a ruleset through IPC', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(
      createLibraryWithRulesetCollections(LIBRARY_PATH, [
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
            requestId: `test-ruleset-${ipcChannel}-${Date.now()}-${Math.random()}`,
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
    const rulesetId = 'ipc-ruleset'
    const createResult = await invoke('create-prompt-ruleset', {
      command: {
        promptCollectionId: SOURCE_COLLECTION_ID,
        contentId: rulesetId,
        title: '',
        fallbackTitle: '',
        rulesetText: 'Initial {{value}}.',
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
          entityType: 'promptRuleset',
          id: rulesetId,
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
            entityType: 'promptRuleset',
            id: rulesetId,
            data: expect.objectContaining({
              title: '',
              fallbackTitle: 'New Ruleset',
              rulesetText: 'Initial {{value}}.'
            })
          })
        ])
      }
    })
    /** Created ruleset snapshot returned by the generic domain response. */
    const createdRuleset = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptRuleset' && snapshot.id === rulesetId
    )
    /** Source collection snapshot after ruleset creation. */
    const createdSourceCollection = createResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptCollection' && snapshot.id === SOURCE_COLLECTION_ID
    )
    expect(createdRuleset.data.status).toBe(PromptRulesetStatus.Active)
    expect(
      (await readRecord(electronApp, 'promptRuleset', rulesetId))?.rulesetText
    ).toContain('Initial {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'ruleset', id: rulesetId }] }
      ]
    })

    const updateResult = await invoke('update-prompt-ruleset', {
      command: {
        contentId: createdRuleset.id,
        title: 'Renamed Ruleset',
        fallbackTitle: '',
        modifiedAt: '2026-07-24T12:00:00Z',
        rulesetText: 'Updated {{value}}.'
      },
      expectations: [
        {
          entityType: 'promptRuleset',
          id: createdRuleset.id,
          expected: 'revision',
          revision: createdRuleset.revision
        }
      ]
    })

    expect(updateResult).toMatchObject({
      success: true,
      payload: {
        snapshots: [
          {
            entityType: 'promptRuleset',
            id: createdRuleset.id,
            data: {
              title: 'Renamed Ruleset',
              fallbackTitle: '',
              rulesetText: 'Updated {{value}}.'
            }
          }
        ]
      }
    })
    /** Updated ruleset snapshot returned by the single-target domain response. */
    const updatedRuleset = updateResult.payload.snapshots[0]

    expect(
      (await readRecord(electronApp, 'promptRuleset', rulesetId))?.rulesetText
    ).toContain('Updated {{value}}.')

    /** Complete ruleset destination accepted by the shared prompt-location channel. */
    const locationCommand = {
      kind: 'ruleset',
      sourcePromptCollectionId: SOURCE_COLLECTION_ID,
      promptId: updatedRuleset.id,
      location: { promptCollectionId: DESTINATION_COLLECTION_ID, categoryId: null, previousEntryId: null, status: PromptRulesetStatus.Active },
      modifiedAt: '2026-08-30T12:00:00Z'
    }
    /** Invalid kinds, ruleset statuses, and nested fields must fail before persistence. */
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
          entityType: 'promptRuleset',
          id: updatedRuleset.id,
          expected: 'revision',
          revision: updatedRuleset.revision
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
                    entries: [{ kind: 'ruleset', id: 'ipc-ruleset' }]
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
    /** Moved ruleset snapshot returned by the generic domain response. */
    const movedRuleset = moveResult.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptRuleset' && snapshot.id === rulesetId
    )

    expect(
      (await readRecord(electronApp, 'promptRuleset', rulesetId))?.rulesetText
    ).toContain('Updated {{value}}.')
    expect(
      await readOrder(electronApp, SOURCE_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })
    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({
      categories: [
        { categoryId: null, entries: [{ kind: 'ruleset', id: rulesetId }] }
      ]
    })

    /** Current session revision participates in atomic editor-state cleanup. */
    const session = await invoke('load-library-ui-state', { libraryId: LIBRARY_ID })
    const deleteResult = await invoke('delete-prompt-ruleset', {
      command: {
        libraryId: LIBRARY_ID,
        promptCollectionId: DESTINATION_COLLECTION_ID,
        contentId: rulesetId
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
          entityType: 'promptRuleset',
          id: rulesetId,
          expected: 'revision',
          revision: movedRuleset.revision
        }
      ]
    })

    expect(await readRecord(electronApp, 'promptRuleset', rulesetId)).toBeNull()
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
          { entityType: 'promptRuleset', id: rulesetId, deleted: true },
          expect.objectContaining({ entityType: 'libraryUiState', id: LIBRARY_ID })
        ])
      }
    })

    expect(
      await readOrder(electronApp, DESTINATION_COLLECTION_ID)
    ).toEqual({ categories: [{ categoryId: null, entries: [] }] })

  })
})
