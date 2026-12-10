import { contentPersistence } from '../Persistence/sqlite/LibraryDatabase'
import { createRevisionData } from './RevisionDataFactory'

/** Committed note records use the same atomic revision lifecycle as other Markdown. */
export const noteData = createRevisionData({
  persistence: contentPersistence('note')
})
