import { noteData } from './NoteData'
import type { Draft } from 'immer'
import type { PersistenceLayer } from '../Persistence/PersistenceTypes'
import type { CommittedStore } from './CommittedStore'
import { promptData } from './PromptData'
import { promptCollectionData } from './PromptCollectionData'
import { promptRulesetData } from './PromptRulesetData'
import { systemSettingsData } from './SystemSettingsData'
import { libraryData } from './LibraryData'
import { categoryData } from './CategoryData'
import type { DomainTargetPolicy } from '@shared/domain/DomainChanges'
import {
  attachedNoteUiStateData,
  userPersistenceData,
  windowStateData,
  libraryUiStateData
} from './UiStateData'

export type DataRecipe<TData> = (draft: Draft<TData>) => void

export type RevisionData<TData, TPersistenceFields> = {
  committedStore: CommittedStore<TData, TPersistenceFields>
  persistence: PersistenceLayer<TData, TPersistenceFields>
  loadDataFromPersistence: (id: string, persistenceFields: TPersistenceFields) => Promise<void>
  emitCommittedRevisionChanged: (id: string) => void
  /** Missing-target deletion behavior for this authoritative collection. */
  targetPolicy: DomainTargetPolicy
}

export const data = {
  systemSettings: systemSettingsData,
  library: libraryData,
  promptCollection: promptCollectionData,
  category: categoryData,
  note: noteData,
  prompt: promptData,
  promptRuleset: promptRulesetData,
  userPersistence: userPersistenceData,
  windowState: windowStateData,
  attachedNoteUiState: attachedNoteUiStateData,
  libraryUiState: libraryUiStateData,
}
