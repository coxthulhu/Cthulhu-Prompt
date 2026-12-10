import { libraryDatabasePersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

export const libraryData = createRevisionData({
  persistence: libraryDatabasePersistence
})
