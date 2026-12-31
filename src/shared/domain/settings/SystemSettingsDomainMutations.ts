import type { DomainPlanner, DomainTarget } from '@shared/domain/DomainChanges'
import { providerIds, type ProviderId } from '@shared/runtime/Providers'
import { isProviderLaunchOptions, type ProviderLaunchOptions } from './ProviderLaunchOptions'
import {
  ATTACHED_NOTE_LINE_RESERVE,
  DEFAULT_SYSTEM_SETTINGS,
  SYSTEM_SETTINGS_ID,
  normalizeAutosavedSystemSettings,
  type AutosavedSystemSettings
} from '@shared/domain/settings/SystemSettings'

/** Seeds the singleton on startup after any saved settings have been loaded. */
export const planInitializeSystemSettingsDomainMutation: DomainPlanner<void> = (state) => {
  if (state.get('systemSettings', SYSTEM_SETTINGS_ID)) return []
  return [{
    type: 'insert',
    entityType: 'systemSettings',
    id: SYSTEM_SETTINGS_ID,
    data: DEFAULT_SYSTEM_SETTINGS
  }]
}

/** Each immediate save owns one preference for one provider. */
export type SetProviderSettingsDomainCommand =
  | { providerId: ProviderId; enabled: boolean }
  | { providerId: ProviderId; launchOptions: ProviderLaunchOptions }

export type SetSystemSettingsDomainCommand = AutosavedSystemSettings | SetProviderSettingsDomainCommand

/** Accept one provider edit or the complete set of autosaved fields. */
export const parseSetSystemSettingsDomainCommand = (
  value: unknown
): SetSystemSettingsDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if ('providerId' in record) {
    const providerId = providerIds.find((id) => id === record.providerId)
    if (!providerId || Object.keys(record).length !== 2) return null
    if (typeof record.enabled === 'boolean') return { providerId, enabled: record.enabled }
    if (isProviderLaunchOptions(providerId, record.launchOptions)) return { providerId, launchOptions: record.launchOptions }
    return null
  }
  if (
    Object.keys(record).length !== 8 ||
    typeof record.promptFontSize !== 'number' ||
    !Number.isFinite(record.promptFontSize) ||
    typeof record.promptEditorMinLines !== 'number' ||
    !Number.isFinite(record.promptEditorMinLines) ||
    typeof record.promptEditorMaxLines !== 'number' ||
    !Number.isFinite(record.promptEditorMaxLines) ||
    typeof record.attachedNoteReservedLines !== 'number' ||
    !Number.isFinite(record.attachedNoteReservedLines) ||
    typeof record.showLineNumbers !== 'boolean' ||
    typeof record.automaticUpdates !== 'boolean' ||
    (record.newPromptFocus !== 'title' && record.newPromptFocus !== 'editor') ||
    (record.updateChannel !== 'stable' && record.updateChannel !== 'prerelease')
  ) {
    return null
  }
  return {
    promptFontSize: record.promptFontSize,
    promptEditorMinLines: record.promptEditorMinLines,
    promptEditorMaxLines: record.promptEditorMaxLines,
    attachedNoteReservedLines: record.attachedNoteReservedLines,
    showLineNumbers: record.showLineNumbers,
    newPromptFocus: record.newPromptFocus,
    automaticUpdates: record.automaticUpdates,
    updateChannel: record.updateChannel
  }
}

/** All settings edits share a revision and update only the fields owned by their command. */
export const planSetSystemSettingsDomainMutation: DomainPlanner<
  SetSystemSettingsDomainCommand
> = (state, command) => {
  /** Current singleton settings required before an update may be planned. */
  const settings = state.get('systemSettings', SYSTEM_SETTINGS_ID)
  /** Stable singleton target returned when settings have not loaded. */
  const targets: DomainTarget[] = [
    { entityType: 'systemSettings', id: SYSTEM_SETTINGS_ID }
  ]
  if (!settings) {
    return { status: 'conflict', reason: 'System settings conflict', targets }
  }
  // Apply the edit to the draft after any invalid form transaction has rolled back.
  if ('providerId' in command) {
    return [{
      type: 'update',
      entityType: 'systemSettings',
      id: SYSTEM_SETTINGS_ID,
      recipe: (draft) => {
        if ('enabled' in command) draft.providerEnabled[command.providerId] = command.enabled
        else draft.providerLaunchOptions[command.providerId] = command.launchOptions
      }
    }]
  }
  const normalizedSettings = normalizeAutosavedSystemSettings(command)
  if (normalizedSettings.promptEditorMaxLines < normalizedSettings.attachedNoteReservedLines + ATTACHED_NOTE_LINE_RESERVE) {
    return { status: 'conflict', reason: 'Editor maximum must leave at least five lines beyond the note reserved lines', targets }
  }
  return [
    {
      type: 'update',
      entityType: 'systemSettings',
      id: SYSTEM_SETTINGS_ID,
      recipe: (draft) => {
        Object.assign(draft, normalizedSettings)
      }
    }
  ]
}
