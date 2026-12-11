export type CommittedEntry<TData, TPersistenceFields> = {
  revision: number
  committed: TData
  persistenceFields: TPersistenceFields
}

export type CommittedStore<TData, TPersistenceFields> = {
  getRevision: (id: string) => number
  getEntry: (id: string) => CommittedEntry<TData, TPersistenceFields> | null
  getAllEntries: () => Array<CommittedEntry<TData, TPersistenceFields>>
  // Use this after initial disk reads.
  setFromDisk: (id: string, data: TData, persistenceFields: TPersistenceFields) => void
  // Use this after disk writes succeed.
  commitAfterWrite: (id: string, data: TData, persistenceFields?: TPersistenceFields) => number
  updatePersistenceFields: (id: string, persistenceFields: TPersistenceFields) => void
  remove: (id: string) => void
  /** Releases cached records without deleting persisted data. */
  clear: () => void
}

export const createCommittedStore = <TData, TPersistenceFields>(): CommittedStore<
  TData,
  TPersistenceFields
> => {
  let entriesById: Record<string, CommittedEntry<TData, TPersistenceFields>> = {}

  /** Revision markers survive deletion until the library is released. */
  const deleted = new Map<string, number>()

  const upsertEntry = (id: string, entry: CommittedEntry<TData, TPersistenceFields>): void => {
    entriesById = {
      ...entriesById,
      [id]: entry
    }
  }

  return {
    clear: () => {
      entriesById = {}
      deleted.clear()
    },
    getRevision: (id) => entriesById[id]?.revision ?? deleted.get(id) ?? 0,
    getEntry: (id) => entriesById[id] ?? null,
    getAllEntries: () => Object.values(entriesById),
    setFromDisk: (id, data, persistenceFields) => {
      upsertEntry(id, {
        revision: deleted.get(id) ?? 0,
        committed: data,
        persistenceFields
      })
    },
    commitAfterWrite: (id, data, persistenceFields) => {
      const existingEntry = entriesById[id]!
      deleted.delete(id)
      const nextRevision = existingEntry.revision + 1
      const nextPersistenceFields =
        persistenceFields === undefined ? existingEntry.persistenceFields : persistenceFields

      upsertEntry(id, {
        revision: nextRevision,
        committed: data,
        persistenceFields: nextPersistenceFields
      })

      return nextRevision
    },
    updatePersistenceFields: (id, persistenceFields) => {
      const existingEntry = entriesById[id]!
      upsertEntry(id, {
        ...existingEntry,
        persistenceFields
      })
    },
    remove: (id) => {
      if (entriesById[id]) deleted.set(id, entriesById[id].revision + 1)
      const { [id]: _removed, ...remainingEntries } = entriesById
      entriesById = remainingEntries
    }
  }
}
