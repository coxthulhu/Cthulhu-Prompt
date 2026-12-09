export type PromptEntryRef = { kind: 'prompt'; id: string }

export type PromptInstructionSetEntryRef = { kind: 'instructionSet'; id: string }

export type CollectionEntryRef = { kind: 'collection'; id: string }

/** Ordered standalone note reference. */
export type NoteEntryRef = { kind: 'note'; id: string }

export type EntryRef = NoteEntryRef | PromptEntryRef | PromptInstructionSetEntryRef | CollectionEntryRef

export interface OrderContainer<TEntry extends EntryRef> {
  entries: TEntry[]
}

export const promptEntryRef = (id: string): PromptEntryRef => ({ kind: 'prompt', id })

export const promptInstructionSetEntryRef = (id: string): PromptInstructionSetEntryRef => ({
  kind: 'instructionSet',
  id
})

export const collectionEntryRef = (id: string): CollectionEntryRef => ({ kind: 'collection', id })

export const findEntryIndex = <TEntry extends EntryRef>(
  entries: readonly TEntry[],
  kind: TEntry['kind'],
  id: string
): number => entries.findIndex((entry) => entry.kind === kind && entry.id === id)

export const removeEntry = <TEntry extends EntryRef>(
  entries: readonly TEntry[],
  kind: TEntry['kind'],
  id: string
): TEntry[] => entries.filter((entry) => entry.kind !== kind || entry.id !== id)

export const resolveEntryInsertIndex = (
  entries: readonly EntryRef[],
  previousEntryId: string | null
): number | null => {
  if (previousEntryId === null) return 0
  const previousIndex = entries.findIndex((entry) => entry.id === previousEntryId)
  return previousIndex === -1 ? null : previousIndex + 1
}

export const moveEntryWithinSubset = <TEntry extends EntryRef>(
  entries: readonly TEntry[],
  entryId: string,
  previousEntryId: string | null,
  isSubsetEntry: (entry: TEntry) => boolean
): TEntry[] => {
  const movedEntry = entries.find((entry) => entry.id === entryId)!
  const subsetEntries = entries.filter(
    (entry) => entry.id !== entryId && isSubsetEntry(entry)
  )
  const insertIndex =
    previousEntryId === null
      ? 0
      : subsetEntries.findIndex((entry) => entry.id === previousEntryId) + 1
  subsetEntries.splice(insertIndex, 0, movedEntry)

  let subsetIndex = 0
  return entries.map((entry) =>
    isSubsetEntry(entry) ? subsetEntries[subsetIndex++]! : entry
  )
}
