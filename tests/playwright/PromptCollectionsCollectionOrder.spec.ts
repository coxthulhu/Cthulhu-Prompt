import { findCollection } from '../helpers/LibraryDatabaseHelpers'
import { showCollectionBrowser, openCollectionCreation } from '../helpers/PromptCollectionHelpers'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { readLibraryCollectionOrder, runSqlQuery, runSqlStatement, seedLibraryState } from '../helpers/UserPersistenceHelpers'
import type { ElectronApplication, Page } from 'playwright'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createLibraryWithCollections,
  createLibraryWithInstructionSetCollections
} from '../fixtures/LibraryFixtures'
import {
  finishActiveDrag,
  moveActiveDragToTarget
} from '../helpers/PromptDragDropHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const COLLECTION_ORDER_LIBRARY_PATH = '/libraries/collection-order'
const CREATE_COLLECTION_LIBRARY_PATH = '/libraries/collection-order-create'
const COMBINED_REPAIR_LIBRARY_PATH = '/libraries/collection-order-combined-repair'
const PROMPT_COLLECTION_SELECTOR_MENU = '[data-testid="new-tab-screen"]'
const PROMPT_COLLECTION_DROPDOWN_ITEM_PREFIX = 'new-tab-collection-'
/** Combined fallback order sorts both kinds' folder names together; equal names keep tasks first. */
const COMBINED_ALPHABETICAL_IDS = ['prompt-alpha', 'instruction-set-alpha', 'instruction-set-beta', 'prompt-zulu']

/** Reads stable IDs from the user's persisted combined SQLite order. */
const readLibraryPromptCollectionIds = async (
  electronApp: ElectronApplication,
  libraryPath: string
): Promise<string[]> =>
  (await readLibraryCollectionOrder(electronApp, libraryPath))!.entries.map((entry) => entry.id)

/** Reads persisted references independently of the renderer's collection cache. */
const readLibraryPromptCollectionEntries = async (
  electronApp: ElectronApplication,
  libraryPath: string
): Promise<Array<{ kind: 'collection'; id: string }>> =>
  (await readLibraryCollectionOrder(electronApp, libraryPath))!.entries

const readPromptCollectionDropdownItemTestIds = async (page: Page): Promise<string[]> => {
  if ((await page.locator(PROMPT_COLLECTION_SELECTOR_MENU).count()) === 0) {
    await showCollectionBrowser(page)
  }

  return await page
    .locator(`[data-testid^="${PROMPT_COLLECTION_DROPDOWN_ITEM_PREFIX}"]`)
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-testid') ?? ''))
}

const promptCollectionDropdownItemSelector = (collectionId: string): string =>
  `[data-testid="${PROMPT_COLLECTION_DROPDOWN_ITEM_PREFIX}${collectionId}"]`


const beginPromptCollectionDropdownDrag = async (page: Page, collectionId: string): Promise<void> => {
  const item = page.locator(promptCollectionDropdownItemSelector(collectionId))
  await item.scrollIntoViewIfNeeded()
  await expect(item).toBeVisible()

  const box = await item.boundingBox()
  if (!box) {
    throw new Error(`Missing prompt collection dropdown geometry for ${collectionId}`)
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 8, { steps: 4 })
  await expect(page.locator('body')).toHaveCSS('cursor', 'grabbing')
}



const createCombinedCollectionLibrary = (libraryPath: string) => ({
  ...createLibraryWithCollections(libraryPath, [
    { folderName: 'Zulu', displayName: 'Zulu', promptCollectionId: 'prompt-zulu' },
    { folderName: 'alpha', displayName: 'Prompt Alpha', promptCollectionId: 'prompt-alpha' }
  ]),
  ...createLibraryWithInstructionSetCollections(libraryPath, [
    { folderName: 'Beta', displayName: 'Instruction Set Beta', collectionId: 'instruction-set-beta' },
    { folderName: 'Alpha', displayName: 'Instruction Set Alpha', collectionId: 'instruction-set-alpha' }
  ])
})

describe('Prompt Collection Order', () => {
  test('persists fallback, creation, rename, and library isolation through reopening', async ({ electronApp, testSetup }) => {
    /** Folder and display names deliberately sort in opposite orders. */
    const libraryPath = '/libraries/sqlite-order'
    /** Another library reuses collection IDs but owns an independent order. */
    const otherPath = `${libraryPath}-other`
    /** Both libraries have the same IDs to expose incorrect storage scope. */
    const filesystem = {
      ...createCombinedCollectionLibrary(libraryPath),
      ...createCombinedCollectionLibrary(otherPath)
    }
    for (const [index, folderName] of ['alpha', 'Zulu'].entries()) {
      /** Existing collection identity remains unchanged while its display name is reversed. */
      const infoPath = `${libraryPath}/DefaultProject/Prompts/${folderName}/_CollectionInfo.json`
      filesystem[infoPath] = JSON.stringify({ ...JSON.parse(filesystem[infoPath]!), displayName: index === 0 ? 'Zulu Display' : 'Alpha Display' })
    }
    await seedLibraryState(electronApp, createDeterministicId(otherPath), 'collection-order', createDeterministicId(`${otherPath}:DefaultProject`), {
      entries: [...COMBINED_ALPHABETICAL_IDS].reverse().map((id) => ({ kind: 'collection', id }))
    })
    testSetup.setLibraryFixtures(filesystem)
    testSetup.selectLibraryFixture(libraryPath)
    /** Real UI actions must persist through clearing the main and renderer caches. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    /** Both libraries append a distinct routine starter to their original order. */
    const originalOrder = [...COMBINED_ALPHABETICAL_IDS, (await findCollection(electronApp, 'MyRoutines', 'routine'))!.id]
    const otherOrder = [...COMBINED_ALPHABETICAL_IDS].reverse()
    expect(await readLibraryPromptCollectionIds(electronApp, libraryPath)).toEqual(originalOrder)
    expect((await runSqlQuery(electronApp, "SELECT DISTINCT storage_scope FROM library_state WHERE state_type = 'collection-order'")).rows).toEqual([{ storage_scope: 'user-specific' }])

    await testHelpers.navigateToPromptCollections('Zulu Display')
    await mainWindow.getByTestId('sidebar-collection-overview-button').click()
    await mainWindow.getByTestId('prompt-collection-title-edit').click()
    await mainWindow.getByTestId('rename-prompt-collection-name-input').fill('Zzz Renamed')
    await mainWindow.getByTestId('rename-prompt-collection-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Zzz Renamed')
    expect(await readLibraryPromptCollectionIds(electronApp, libraryPath)).toEqual(originalOrder)

    await showCollectionBrowser(mainWindow)
    await openCollectionCreation(mainWindow, 'instructionSet')
    await mainWindow.getByTestId('create-prompt-collection-name-input').fill('New Collection')
    await mainWindow.getByTestId('create-prompt-collection-button').click()
    await expect.poll(() => readLibraryPromptCollectionIds(electronApp, libraryPath)).toEqual([
      expect.any(String), ...originalOrder
    ])
    /** Captured stable IDs must survive opening a library with conflicting orders. */
    const savedIds = await readLibraryPromptCollectionIds(electronApp, libraryPath)
    for (const path of [otherPath, libraryPath]) {
      await testHelpers.navigateToHomeScreen()
      await testHelpers.clearLibraryViaUI()
      testSetup.selectLibraryFixture(path)
      await testHelpers.setupLibraryViaUI()
      if (path === otherPath) otherOrder.push((await findCollection(electronApp, 'MyRoutines', 'routine'))!.id)
      await expect.poll(() => readPromptCollectionDropdownItemTestIds(mainWindow)).toEqual(
        (path === otherPath ? otherOrder : savedIds).map((id) => `${PROMPT_COLLECTION_DROPDOWN_ITEM_PREFIX}${id}`)
      )
      await mainWindow.keyboard.press('Escape')
    }
    expect(await readLibraryPromptCollectionIds(electronApp, otherPath)).toEqual(otherOrder)
  })

  test('rolls back the SQLite order and collection creation when the collection-order write fails', async ({ electronApp, testSetup }) => {
    /** The favorites write follows the order write, so the order must roll back when it fails. */
    const libraryPath = '/libraries/sqlite-order-rollback'
    testSetup.setLibraryFixtures(createCombinedCollectionLibrary(libraryPath))
    testSetup.selectLibraryFixture(libraryPath)
    /** Creation uses the real mutation and staged filesystem commit. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Prompt Alpha')
    await runSqlStatement(electronApp, `CREATE TRIGGER reject_collection_order BEFORE INSERT ON library_state
      WHEN NEW.state_type = 'collection-order' BEGIN SELECT RAISE(ABORT, 'Controlled collection order failure'); END`)
    await showCollectionBrowser(mainWindow)
    await openCollectionCreation(mainWindow)
    await mainWindow.getByTestId('create-prompt-collection-name-input').fill('Retry Collection')
    await mainWindow.getByTestId('create-prompt-collection-button').click()
    await expect(mainWindow.getByTestId('create-prompt-collection-name-error')).toBeVisible()
    expect(await readLibraryPromptCollectionIds(electronApp, libraryPath)).toEqual([...COMBINED_ALPHABETICAL_IDS, (await findCollection(electronApp, 'MyRoutines', 'routine'))!.id])
    expect(await findCollection(electronApp, 'RetryCollection').then(Boolean)).toBe(false)
    await runSqlStatement(electronApp, 'DROP TRIGGER reject_collection_order')
    await mainWindow.getByTestId('create-prompt-collection-button').click()
    // The successful retry opens the created collection.
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Retry Collection')
    await expect.poll(() => readLibraryPromptCollectionIds(electronApp, libraryPath)).toEqual([
      expect.any(String), ...COMBINED_ALPHABETICAL_IDS, expect.stringMatching(/^[a-f0-9]{32}$/)
    ])
    expect(await findCollection(electronApp, 'RetryCollection').then(Boolean)).toBe(true)
    expect(testSetup.getRendererErrors().some((error) => error.message.includes('Controlled collection order failure'))).toBe(true)
    testSetup.removeRendererErrorsContaining('Controlled collection order failure')
  })

  test('loads explicitly ordered collections before unordered collections sorted by disk name', async ({
    electronApp,
    testSetup
  }) => {
    const filesystem = createLibraryWithCollections(COLLECTION_ORDER_LIBRARY_PATH, [
      { folderName: 'zeta', displayName: 'Zeta', promptCollectionId: 'collection-zeta' },
      { folderName: 'Alpha', displayName: 'Alpha', promptCollectionId: 'collection-alpha' },
      { folderName: 'middle', displayName: 'Middle', promptCollectionId: 'collection-middle' },
      { folderName: 'beta', displayName: 'Beta', promptCollectionId: 'collection-beta' }
    ])
    await seedLibraryState(electronApp, createDeterministicId(COLLECTION_ORDER_LIBRARY_PATH), 'collection-order', createDeterministicId(`${COLLECTION_ORDER_LIBRARY_PATH}:DefaultProject`), {
      entries: ['missing-collection', 'collection-middle', 'collection-middle', 'collection-zeta'].map((id) => ({ kind: 'collection', id }))
    })

    testSetup.setLibraryFixtures(filesystem)
    testSetup.selectLibraryFixture(COLLECTION_ORDER_LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    const librarySetupResult = await testHelpers.setupLibraryViaUI()
    expect(librarySetupResult!.libraryReady).toBe(true)
    /** The fixture places the project's routine collection last. */
    const routineId = (await findCollection(electronApp, 'MyRoutines', 'routine'))!.id

    await expect
      .poll(async () => await readPromptCollectionDropdownItemTestIds(mainWindow))
      .toEqual([
        'new-tab-collection-collection-middle',
        'new-tab-collection-collection-zeta',
        'new-tab-collection-collection-alpha',
        'new-tab-collection-collection-beta',
        `new-tab-collection-${routineId}`
      ])
    await expect(
      await readLibraryPromptCollectionIds(electronApp, COLLECTION_ORDER_LIBRARY_PATH)
    ).toEqual(['collection-middle', 'collection-zeta', 'collection-alpha', 'collection-beta', routineId])
    await expect(
      await readLibraryPromptCollectionEntries(electronApp, COLLECTION_ORDER_LIBRARY_PATH)
    ).toEqual(
      ['collection-middle', 'collection-zeta', 'collection-alpha', 'collection-beta', routineId].map((id) => ({
        kind: 'collection',
        id
      }))
    )
    await expect(
      mainWindow.locator('[data-testid="sidebar-prompt-collection-modified-time"]')
    ).toHaveCount(0)
  })

  test('repairs the combined order and reorders collections across kinds', async ({
    electronApp,
    testSetup
  }) => {
    const filesystem = createCombinedCollectionLibrary(COMBINED_REPAIR_LIBRARY_PATH)



    testSetup.setLibraryFixtures(filesystem)
    testSetup.selectLibraryFixture(COMBINED_REPAIR_LIBRARY_PATH)
    await testSetup.prepareLibraryFixture(COMBINED_REPAIR_LIBRARY_PATH)
    await runSqlStatement(electronApp, "DELETE FROM library_state WHERE state_type = 'collection-order'")
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    const routineId = (await findCollection(electronApp, 'MyRoutines', 'routine'))!.id
    const initial = ['prompt-alpha', 'instruction-set-alpha', 'instruction-set-beta', routineId, 'prompt-zulu']
    await expect
      .poll(async () => await readLibraryPromptCollectionIds(electronApp, COMBINED_REPAIR_LIBRARY_PATH))
      .toEqual(initial)
    await expect
      .poll(async () => await readPromptCollectionDropdownItemTestIds(mainWindow))
      .toEqual(initial.map((id) => `${PROMPT_COLLECTION_DROPDOWN_ITEM_PREFIX}${id}`))

    // An instruction set collection can move ahead of task collections in the shared order.
    await beginPromptCollectionDropdownDrag(mainWindow, 'instruction-set-beta')
    // The tile's left half drops before it.
    await moveActiveDragToTarget(mainWindow, promptCollectionDropdownItemSelector('prompt-alpha'), 'center', 'left')
    await finishActiveDrag(mainWindow)
    await expect
      .poll(async () => await readLibraryPromptCollectionIds(electronApp, COMBINED_REPAIR_LIBRARY_PATH))
      .toEqual(['instruction-set-beta', 'prompt-alpha', 'instruction-set-alpha', routineId, 'prompt-zulu'])
  })

  test('adds new collections to the top of the persisted collection order', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(
      createLibraryWithCollections(CREATE_COLLECTION_LIBRARY_PATH, [
        { folderName: 'Alpha', displayName: 'Alpha', promptCollectionId: 'collection-alpha' },
        { folderName: 'Beta', displayName: 'Beta', promptCollectionId: 'collection-beta' }
      ])
    )
    testSetup.selectLibraryFixture(CREATE_COLLECTION_LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    const librarySetupResult = await testHelpers.setupLibraryViaUI()
    expect(librarySetupResult!.libraryReady).toBe(true)
    /** The fixture places the project's routine collection last. */
    const routineId = (await findCollection(electronApp, 'MyRoutines', 'routine'))!.id

    await showCollectionBrowser(mainWindow)
    await openCollectionCreation(mainWindow)
    await mainWindow.locator('[data-testid="create-prompt-collection-name-input"]').fill('New Collection')
    await mainWindow.locator('[data-testid="create-prompt-collection-button"]').click()

    await expect
      .poll(async () => await readPromptCollectionDropdownItemTestIds(mainWindow))
      .toEqual([
        expect.stringMatching(/^new-tab-collection-(?!collection-alpha|collection-beta)/),
        'new-tab-collection-collection-alpha',
        'new-tab-collection-collection-beta',
        `new-tab-collection-${routineId}`
      ])
    await expect
      .poll(
        async () => await readLibraryPromptCollectionIds(electronApp, CREATE_COLLECTION_LIBRARY_PATH)
      )
      .toEqual([expect.not.stringMatching(/^collection-(alpha|beta)$/), 'collection-alpha', 'collection-beta', routineId])
  })


})
