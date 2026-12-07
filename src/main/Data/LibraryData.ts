import { libraryDatabasePersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

const emitCommittedRevisionChanged = (_id: string): void => {
  // TODO: Emit committed library update events.
}

export const libraryData = createRevisionData({
  persistence: libraryDatabasePersistence,
  emitCommittedRevisionChanged
})
