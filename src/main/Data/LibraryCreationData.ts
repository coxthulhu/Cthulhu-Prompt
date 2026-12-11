import { contentPersistence, libraryDatabasePersistence, starterLibraryPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { writeWindowTabs, writeLibraryTab } from '../Persistence/sqlite/TabSessionPersistence'
import { createScratchDataset, type DomainDataset } from './DomainDataset'

/** Writes a new library's identity, projects and content into its unpublished file attached as `starter`. */
export const createLibrarySeedDataset = (): DomainDataset => createScratchDataset({
  library: starterLibraryPersistence,
  promptCollection: contentPersistence('promptCollection', 'starter'),
  category: contentPersistence('category', 'starter'),
  prompt: contentPersistence('prompt', 'starter'),
  promptWorkflow: contentPersistence('promptWorkflow', 'starter'),
  note: contentPersistence('note', 'starter')
})

/** Writes a published library's private order and starter tabs without loading the library. */
export const createPublishedLibraryDataset = (): DomainDataset => createScratchDataset({
  // Inserting a library with no previous revision writes only its private order.
  library: libraryDatabasePersistence,
  libraryUiState: { command: writeWindowTabs },
  libraryTab: { command: writeLibraryTab }
})
