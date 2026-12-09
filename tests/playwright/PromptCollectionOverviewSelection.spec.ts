import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithInstructionSetCollections } from '../fixtures/LibraryFixtures'

/** Exercises overview highlights through the real sidebar and collection screen. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Isolated library shared by the overview fixtures. */
const LIBRARY_PATH = '/libraries/overview-selection'

describe('Prompt collection overview selection', () => {
  test('highlights only the current status first prompt and leaves an empty status unselected', async ({ testSetup }) => {
    /** Give each status two entries with distinct titles. */
    const structure = createLibraryWithCollections(LIBRARY_PATH, [{
      folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks',
      prompts: [PromptStatus.Todo, PromptStatus.Backlog, PromptStatus.Completed].flatMap((status) => [
        { id: `${status}-first`, title: `${status} first`, promptText: 'First body.', status,
          finalizedAt: '2026-07-02T00:00:00.000Z' },
        { id: `${status}-second`, title: `${status} second`, promptText: 'Second body.', status,
          finalizedAt: '2026-07-01T00:00:00.000Z' }
      ])
    }])
    testSetup.setLibraryFixtures(structure)
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Real window and library navigation for the populated task collection. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Tasks')

    // Each workflow must highlight its own first entry without retaining another workflow's highlight.
    for (const [mode, status] of [['active', PromptStatus.Todo], ['backlog', PromptStatus.Backlog], ['completed', PromptStatus.Completed]] as const) {
      await mainWindow.getByTestId(`prompt-collection-${mode}-filter`).click()
      await mainWindow.getByTestId('sidebar-collection-overview-button').click()
      await expect(mainWindow.getByTestId(`prompt-tree-${mode}-prompt-${status}-first`)).toHaveAttribute('aria-current', 'true')
      await expect(mainWindow.locator('.sidebarPromptTree [aria-current="true"]')).toHaveCount(1)
      await expect(mainWindow.getByTestId('sidebar-collection-overview-button')).not.toHaveAttribute('data-active', 'true')
      await expect.poll(() => testHelpers.getElementScrollTop('[data-testid="prompt-collection-virtual-window"]')).toBe(0)
    }
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await mainWindow.getByTestId('sidebar-collection-overview-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.locator('.sidebarPromptTree [aria-current="true"]')).toHaveCount(0)
    await expect(mainWindow.getByTestId('sidebar-collection-overview-button')).not.toHaveAttribute('data-active', 'true')
  })

  // Both content kinds must retain a first category highlight even when that category is empty or collapsed.
  for (const kind of ['prompt', 'instructionSet'] as const) {
    test(`highlights an empty first category in a ${kind} collection while expanded and collapsed`, async ({ testSetup }) => {
      testSetup.setLibraryFixtures(kind === 'instructionSet'
        ? createLibraryWithInstructionSetCollections(LIBRARY_PATH, [{
            folderName: 'Content', displayName: 'Content', collectionId: 'content',
            categories: [
              { categoryName: 'First', displayName: 'First', categoryId: 'first' },
              { categoryName: 'Second', displayName: 'Second', categoryId: 'second', instructionSets: [
                { id: 'later', title: 'Later', instructionSetText: 'Later instruction set.' }
              ] }
            ]
          }])
        : {
            ...createLibraryWithCollections(LIBRARY_PATH, [{ folderName: 'Content', displayName: 'Content', promptCollectionId: 'content', prompts: [
              { id: 'later', title: 'Later', promptText: 'Later prompt.', category: 'second' }
            ] }]),
            [`${LIBRARY_PATH}/DefaultProject/Prompts/Content/Categories/First.category.json`]: JSON.stringify({ id: 'first', displayName: 'First', shortDescription: null, initialPromptText: '' }),
            [`${LIBRARY_PATH}/DefaultProject/Prompts/Content/Categories/Second.category.json`]: JSON.stringify({ id: 'second', displayName: 'Second', shortDescription: null, initialPromptText: '' }),
            [`${LIBRARY_PATH}/DefaultProject/Prompts/Content/Active/_CategoryOrder.json`]: JSON.stringify({ categories: [{ categoryId: null, entries: [] }, { categoryId: 'first', entries: [] }, { categoryId: 'second', entries: [{ kind: 'prompt', id: 'later' }] }] })
          })
      testSetup.selectLibraryFixture(LIBRARY_PATH)
      /** Real window and navigation helpers for this content kind. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
      await testHelpers.setupLibraryViaUI()
      await testHelpers.navigateToPromptCollections('Content')
      /** Category toggle controls expansion independently of the row highlight. */
      const category = mainWindow.getByTestId(`prompt-tree-${kind === 'instructionSet' ? 'instruction-set' : 'active'}-category-toggle-button-First`)
      /** Category wrapper owns the visible active styling. */
      const categoryRow = mainWindow.locator('.sidebarPromptTreeRow').filter({ has: category })
      await expect(categoryRow).toHaveAttribute('data-row-state', 'active')
      await expect(mainWindow.locator('.sidebarPromptTreeRow[data-row-state="active"]')).toHaveCount(1)
      await expect(category).toHaveAttribute('aria-expanded', 'true')
      await category.click()
      await expect(category).toHaveAttribute('aria-expanded', 'false')
      await mainWindow.getByTestId('sidebar-collection-overview-button').click()
      await expect(categoryRow).toHaveAttribute('data-row-state', 'active')
      await expect(mainWindow.locator('.sidebarPromptTreeRow[data-row-state="active"]')).toHaveCount(1)
      await expect(category).toHaveAttribute('aria-expanded', 'false')
      await expect(mainWindow.getByTestId('sidebar-collection-overview-button')).not.toHaveAttribute('data-active', 'true')
    })
  }

  test('highlights the first instruction set and clears the highlight in an empty instruction set collection', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
      { folderName: 'Content', displayName: 'Content', collectionId: 'content', instructionSets: [
        { id: 'first', title: 'First', instructionSetText: 'First instruction set.' },
        { id: 'second', title: 'Second', instructionSetText: 'Second instruction set.' }
      ] },
      { folderName: 'Empty', displayName: 'Empty', collectionId: 'empty' }
    ]))
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Real window and navigation helpers for populated and empty instruction set collections. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Content')
    await expect(mainWindow.getByTestId('prompt-tree-instruction-set-prompt-first')).toHaveAttribute('aria-current', 'true')
    await mainWindow.getByTestId('prompt-tree-instruction-set-prompt-second').click()
    await expect(mainWindow.getByTestId('prompt-tree-instruction-set-prompt-second')).toHaveAttribute('aria-current', 'true')
    await mainWindow.getByTestId('sidebar-collection-overview-button').click()
    await expect(mainWindow.getByTestId('prompt-tree-instruction-set-prompt-first')).toHaveAttribute('aria-current', 'true')
    await testHelpers.navigateToPromptCollections('Empty')
    await expect(mainWindow.locator('.sidebarPromptTree [aria-current="true"]')).toHaveCount(0)
    await expect(mainWindow.getByTestId('sidebar-collection-overview-button')).not.toHaveAttribute('data-active', 'true')
  })
})
