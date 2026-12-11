import type { DomainEntityMap, RendererDomainEntityType } from '@shared/domain/DomainChanges'
import type { IpcResult } from '@shared/ipc/IpcResult'

/** Authoritative present or deleted snapshot for one registered domain entity type. */
export type AuthoritativeSnapshotFor<TEntityType extends RendererDomainEntityType> =
  | {
      entityType: TEntityType
      id: string
      revision: number
      data: DomainEntityMap[TEntityType]
    }
  | {
      entityType: TEntityType
      id: string
      revision: number
      deleted: true
    }

/** Authoritative snapshot union shared by queries and mutations. */
export type AuthoritativeSnapshot = {
  [TEntityType in RendererDomainEntityType]: AuthoritativeSnapshotFor<TEntityType>
}[RendererDomainEntityType]

/** Generic authoritative snapshot payload shared by query and mutation responses. */
export type AuthoritativeSnapshotPayload = {
  snapshots: AuthoritativeSnapshot[]
}

/** No-payload query result containing authoritative snapshots. */
export type AuthoritativeSnapshotQueryResult = IpcResult<AuthoritativeSnapshotPayload>

/** One successful live commit, delivered in main queue order. */
export const COMMITTED_SNAPSHOTS_CHANNEL = 'domain-snapshots-committed'

/** Library identity prevents a late delivery reaching another library with matching IDs. */
export type CommittedSnapshots = AuthoritativeSnapshotPayload & { libraryId: string | null }
