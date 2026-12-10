import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

/** Authoritative in-memory category store backed by category JSON files. */
export const categoryData = createRevisionData({
  persistence: contentPersistence('category')
})
