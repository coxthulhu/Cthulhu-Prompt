import { createPlaywrightTestSuite, type PlaywrightTestFixtures } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithInstructionSetCollections } from '../fixtures/LibraryFixtures'
import { clickPromptCollectionItem } from '../helpers/PromptCollectionHelpers'
import { readTabSession, readCollectionView, seedUserPersistence, seedLibraryUiState } from '../helpers/UserPersistenceHelpers'

/** Real sidebar and startup coverage for collection-specific status navigation. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Stable fixture path shared by the task and instruction set activities. */
const LIBRARY_PATH = '/libraries/status-navigation'
/** Stable identity for direct SQLite persistence assertions. */
const LIBRARY_ID = 'status-navigation-library'
/** Status modes exercised by the task-collection sidebar. */
type Mode = 'active' | 'backlog' | 'completed' | 'archived'

/** Starts two task collections and one instruction set collection with deliberately collapsed accordion sections. */
const startLibrary = async (
  { electronApp, testSetup }: Pick<PlaywrightTestFixtures, 'electronApp' | 'testSetup'>,
  selectedMode: Mode = 'active'
) => {
  testSetup.setLibraryFixtures({
    ...createLibraryWithInstructionSetCollections(LIBRARY_PATH, [{
      folderName: 'Instruction Sets', displayName: 'Instruction Sets', collectionId: 'Instruction Sets'
    }]),
    ...createLibraryWithCollections(LIBRARY_PATH, ['Alpha', 'Beta'].map((id) => ({
      folderName: id, displayName: id, promptCollectionId: id
    })), { settings: { libraryId: LIBRARY_ID } })
  })
  await seedUserPersistence(electronApp, { lastLibraryPath: (await testSetup.prepareLibraryFixture(LIBRARY_PATH)).path })
  await seedLibraryUiState(electronApp, {
    libraryId: LIBRARY_ID,
    selectedScreen: 'project',
    selectedScreenData: { promptCollectionId: 'Alpha' },
    promptCollectionViewEntries: [
      {
        contentOwnerId: 'Alpha', selectedEntryId: 'collection-header', selectedMode,
        shownFinalStatusGroups: {
          completed: selectedMode === 'completed', archived: selectedMode === 'archived'
        }
      },
      {
        contentOwnerId: 'Instruction Sets', selectedEntryId: 'collection-header', selectedMode: 'active',
        shownFinalStatusGroups: {}
      }
    ],
    accordionViewEntries: [{
      persistenceId: 'sidebar-prompt-statuses',
      sections: ['active', 'backlog', 'completed', 'archived'].map((id) => ({
        id, isExpanded: false, configuredExpandedHeightPx: id === 'active' ? 400 : 200
      }))
    }]
  })
  return testSetup.setupAndStart({ library: { scenario: 'none' } })
}

/** Reads saved modes and visibility independently of renderer-session memory. */
const readNavigation = async (electronApp: PlaywrightTestFixtures['electronApp']) => {
  return await Promise.all(['Alpha', 'Beta', 'Instruction Sets'].map(async (id) => {
    /** Actual independently owned saved collection view. */
    const view = await readCollectionView(electronApp, LIBRARY_ID, id)
    return { id, mode: view?.selectedMode, shown: view?.shownFinalStatusGroups }
  }))
}

describe('Prompt collection status navigation', () => {
  // Startup must restore every nondefault mode without inventing a previous session visit.
  for (const mode of ['backlog', 'completed', 'archived'] as const) {
    test(`restores ${mode} at startup and preserves its saved collapsed section`, async ({ electronApp, testSetup }) => {
      /** Renderer launched from persisted navigation with no in-memory return history. */
      const { mainWindow } = await startLibrary({ electronApp, testSetup }, mode)
      await expect(mainWindow.getByTestId(`prompt-collection-${mode}-filter`)).toHaveAttribute('aria-pressed', 'true')
      await expect(mainWindow.getByTestId(`sidebar-prompt-status-accordion-header-${mode}`)).toHaveAttribute('aria-expanded', 'false')
      await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-active')).toHaveAttribute('aria-expanded', 'false')
      await expect(mainWindow.getByTestId(`sidebar-prompt-status-accordion-section-${mode === 'archived' ? 'completed' : 'archived'}`)).toHaveCount(0)
      await expect.poll(async () => (await readCollectionView(electronApp, LIBRARY_ID))
        ?.accordionSections.find((section) => section.id === mode))
        .toEqual({ id: mode, isExpanded: false, configuredExpandedHeightPx: 200 })

      if (mode !== 'backlog') {
        await mainWindow.getByTestId(`toggle-${mode}-prompts-button`).click()
        await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toHaveAttribute('aria-pressed', 'true')
        await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-active')).toHaveAttribute('aria-expanded', 'true')
      }
    })
  }

  test('returns through visible history independently for each root and leaves unselected closures in place', async ({ electronApp, testSetup }) => {
    /** Empty task collections keep navigation controls available throughout the history sequence. */
    const { mainWindow } = await startLibrary({ electronApp, testSetup })
    await mainWindow.getByTestId('prompt-collection-backlog-filter').click()
    if (await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog').getAttribute('aria-expanded') === 'true') await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog').click()
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toHaveAttribute('aria-pressed', 'true')
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-backlog-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog')).toHaveAttribute('aria-expanded', 'true')

    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-completed').click()
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-completed-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-completed')).toHaveAttribute('aria-expanded', 'true')
    await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-completed').click()

    await clickPromptCollectionItem(mainWindow, 'Beta')
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-section-completed')).toHaveCount(0)
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toHaveAttribute('aria-pressed', 'true')
    await clickPromptCollectionItem(mainWindow, 'Alpha')
    await expect(mainWindow.getByTestId('prompt-collection-completed-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-completed')).toHaveAttribute('aria-expanded', 'false')
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-backlog-filter')).toHaveAttribute('aria-pressed', 'true')
  })

  test('persists independent roots across other activities and a fresh renderer session', async ({ electronApp, testSetup }) => {
    /** Task and instruction set collections share persistence plumbing while retaining separate navigation. */
    const { mainWindow, testHelpers } = await startLibrary({ electronApp, testSetup })
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await clickPromptCollectionItem(mainWindow, 'Beta')
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await mainWindow.getByTestId('prompt-collection-backlog-filter').click()
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Active')
    await testHelpers.navigateToPromptCollections('Beta')
    await expect(mainWindow.getByTestId('prompt-collection-backlog-filter')).toHaveAttribute('aria-pressed', 'true')

    for (const activity of ['home', 'settings'] as const) {
      if (await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog').getAttribute('aria-expanded') === 'true') await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog').click()
      await mainWindow.getByTestId(`nav-button-${activity}`).click()
      await mainWindow.getByTestId('work-tab').getByRole('tab').first().click()
      await expect(mainWindow.getByTestId('prompt-collection-backlog-filter')).toHaveAttribute('aria-pressed', 'true')
      await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog')).toHaveAttribute('aria-expanded', 'false')
    }
    await expect.poll(() => readNavigation(electronApp)).toEqual([
      { id: 'Alpha', mode: 'archived', shown: { completed: true, archived: true } },
      { id: 'Beta', mode: 'backlog', shown: { completed: true } },
      { id: 'Instruction Sets', mode: 'active', shown: {} }
    ])
    await testHelpers.navigateToHomeScreen()
    await expect.poll(async () => (await readTabSession(electronApp, LIBRARY_ID)).user?.selectedTabId).toBe('home')
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await mainWindow.getByTestId('work-tab').getByRole('tab').first().click()
    await expect(mainWindow.getByTestId('prompt-collection-backlog-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-section-completed')).toBeVisible()
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-section-archived')).toHaveCount(0)
    await clickPromptCollectionItem(mainWindow, 'Alpha')
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toHaveAttribute('aria-pressed', 'true')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-section-completed')).toBeVisible()
    // Persisted visibility does not count as a visit in the new session's return history.
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-completed-filter')).toHaveAttribute('aria-pressed', 'true')
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Active')
  })
})
