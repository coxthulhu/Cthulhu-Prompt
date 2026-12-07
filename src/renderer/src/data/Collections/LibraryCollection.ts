import { createCollection } from '@tanstack/svelte-db'
import type { Library } from '@shared/domain/library/Library'
import { revisionCollectionOptions } from './RevisionCollection'

export const libraryCollection = createCollection(
  revisionCollectionOptions<Library>({
    id: 'libraries',
    getKey: (library) => library.id
  })
)
