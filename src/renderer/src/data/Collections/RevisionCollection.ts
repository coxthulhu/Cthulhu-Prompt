import type {
  ChangeMessageOrDeleteKeyMessage,
  Collection,
  CollectionConfig,
  SyncConfig,
  UtilsRecord
} from '@tanstack/svelte-db'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { DomainTargetPolicy } from '@shared/domain/DomainChanges'

export interface RevisionCollectionUtils<TRecord extends object> extends UtilsRecord {
  /** Clears all authoritative records and revision metadata at a library boundary. */
  clearAuthoritative: () => void
  upsertAuthoritative: (snapshot: RevisionEnvelope<TRecord>) => void
  upsertManyAuthoritative: (snapshots: Array<RevisionEnvelope<TRecord>>) => void
  deleteAuthoritative: (key: string, revision?: number) => void
  deleteManyAuthoritative: (keys: Array<string>) => void
  /** Reports whether the latest authoritative snapshot contains the key. */
  hasAuthoritative: (key: string) => boolean
  getAuthoritativeRevision: (key: string) => number
  /** Missing-target behavior used when domain mutations delete this collection's records. */
  targetPolicy: DomainTargetPolicy
}

type RevisionCollectionConfig<TRecord extends object> = {
  id: string
  getKey: (record: TRecord) => string
  initialData?: Array<RevisionEnvelope<TRecord>>
  shouldAcceptEqualRevision?: (params: { currentRecord: TRecord; nextRecord: TRecord }) => boolean
  targetPolicy?: DomainTargetPolicy
}

type RevisionCollectionOptionsResult<TRecord extends object> = CollectionConfig<
  TRecord,
  string,
  never,
  RevisionCollectionUtils<TRecord>
> & {
  utils: RevisionCollectionUtils<TRecord>
}

export const revisionCollectionOptions = <TRecord extends object>(
  config: RevisionCollectionConfig<TRecord>
): RevisionCollectionOptionsResult<TRecord> => {
  const {
    id,
    getKey,
    initialData = [],
    shouldAcceptEqualRevision,
    targetPolicy = 'requirePresent'
  } = config
  const authoritativeRevisions = new Map<string, number>()
  /** A deleted key remains absent while rejecting delayed copies of its old value. */
  const deletedRevisions = new Map<string, number>()

  let syncBegin: ((options?: { immediate?: boolean }) => void) | null = null
  let syncWrite: ((message: ChangeMessageOrDeleteKeyMessage<TRecord, string>) => void) | null = null
  let syncCommit: (() => void) | null = null
  let collection: Collection<TRecord, string, RevisionCollectionUtils<TRecord>> | null = null

  const writeManyAuthoritative = (
    messages: Array<ChangeMessageOrDeleteKeyMessage<TRecord, string>>
  ): void => {
    if (!syncBegin || !syncWrite || !syncCommit) {
      return
    }
    if (messages.length === 0) {
      return
    }

    // Side effect: bypass pending optimistic persistence and apply server truth immediately.
    syncBegin({ immediate: true })
    for (const message of messages) {
      syncWrite(message)
    }
    syncCommit()
  }

  const getAuthoritativeRevision = (key: string): number => {
    return authoritativeRevisions.get(key) ?? deletedRevisions.get(key) ?? -1
  }

  const collectUpsertMessages = (
    snapshots: Array<RevisionEnvelope<TRecord>>
  ): Array<ChangeMessageOrDeleteKeyMessage<TRecord, string>> => {
    const messages: Array<ChangeMessageOrDeleteKeyMessage<TRecord, string>> = []

    for (const snapshot of snapshots) {
      const key = snapshot.id
      if (snapshot.revision <= (deletedRevisions.get(key) ?? -1)) continue
      // A pending optimistic delete hides the row while earlier updates still target the synced base.
      const hasKnownRecord = authoritativeRevisions.has(key)
      const currentRevision = authoritativeRevisions.get(key) ?? 0

      if (hasKnownRecord) {
        if (snapshot.revision < currentRevision) {
          continue
        }

        if (snapshot.revision === currentRevision) {
          const currentRecord = collection?.get(key)
          if (
            !currentRecord ||
            !shouldAcceptEqualRevision?.({
              currentRecord,
              nextRecord: snapshot.data
            })
          ) {
            continue
          }
        }
      }

      deletedRevisions.delete(key)
      authoritativeRevisions.set(key, snapshot.revision)
      messages.push({
        type: hasKnownRecord ? 'update' : 'insert',
        value: snapshot.data
      })
    }

    return messages
  }

  const collectDeleteMessages = (
    keys: Array<string>
  ): Array<ChangeMessageOrDeleteKeyMessage<TRecord, string>> => {
    const messages: Array<ChangeMessageOrDeleteKeyMessage<TRecord, string>> = []

    for (const key of keys) {
      authoritativeRevisions.delete(key)
      messages.push({
        type: 'delete',
        key
      })
    }

    return messages
  }

  const sync: SyncConfig<TRecord, string> = {
    // Authoritative snapshots replace entire records, including removed optional fields.
    rowUpdateMode: 'full',
    sync: (params) => {
      syncBegin = params.begin
      syncWrite = params.write
      syncCommit = params.commit
      collection = params.collection as Collection<
        TRecord,
        string,
        RevisionCollectionUtils<TRecord>
      >

      if (initialData.length > 0) {
        params.begin()
        for (const snapshot of initialData) {
          authoritativeRevisions.set(snapshot.id, snapshot.revision)
          params.write({
            type: 'insert',
            value: snapshot.data
          })
        }
        params.commit()
      }

      params.markReady()

      return () => {
        syncBegin = null
        syncWrite = null
        syncCommit = null
        collection = null
      }
    },
    getSyncMetadata: () => ({})
  }

  return {
    id,
    getKey,
    sync,
    utils: {
      clearAuthoritative: () => {
        deletedRevisions.clear()
        writeManyAuthoritative(collectDeleteMessages([...authoritativeRevisions.keys()]))
      },
      upsertAuthoritative: (snapshot) => {
        writeManyAuthoritative(collectUpsertMessages([snapshot]))
      },
      upsertManyAuthoritative: (snapshots) => {
        writeManyAuthoritative(collectUpsertMessages(snapshots))
      },
      deleteAuthoritative: (key, revision) => {
        if (revision !== undefined) {
          if (revision <= getAuthoritativeRevision(key)) return
          deletedRevisions.set(key, revision)
        } else deletedRevisions.delete(key)
        writeManyAuthoritative(collectDeleteMessages([key]))
      },
      deleteManyAuthoritative: (keys) => {
        writeManyAuthoritative(collectDeleteMessages(keys))
      },
      hasAuthoritative: (key) => authoritativeRevisions.has(key),
      getAuthoritativeRevision,
      targetPolicy
    },
    startSync: true,
    gcTime: 0
  }
}
