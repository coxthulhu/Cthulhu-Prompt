import type { DomainPlanner, DomainTarget } from '@shared/domain/DomainChanges'
import { providerIds } from '@shared/runtime/Providers'
import { isProviderLaunchOptions } from './ProviderLaunchOptions'
import {
  ATTACHED_NOTE_LINE_RESERVE,
  DEFAULT_SYSTEM_SETTINGS,
  SYSTEM_SETTINGS_ID,
  normalizeSystemSettings,
  type SystemSettings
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

/** Renderer-authored command containing the complete desired system settings. */
export type SetSystemSettingsDomainCommand = SystemSettings

/** Strict runtime parser for complete system-settings replacement commands. */
export const parseSetSystemSettingsDomainCommand = (
  value: unknown
): SetSystemSettingsDomainCommand | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  /** Validate every toggle before accepting a complete settings replacement. */
  const enabled = record.providerEnabled as SystemSettings['providerEnabled']
  /** Each provider must supply a complete, validated set of launch preferences. */
  const options = record.providerLaunchOptions as SystemSettings['providerLaunchOptions']
  if (
    Object.keys(record).length !== Object.keys(DEFAULT_SYSTEM_SETTINGS).length ||
    !enabled || typeof enabled !== 'object' || Array.isArray(enabled) ||
    Object.keys(enabled).length !== providerIds.length ||
    providerIds.some((id) => typeof enabled[id] !== 'boolean') ||
    !options || typeof options !== 'object' || Array.isArray(options) ||
    Object.keys(options).length !== providerIds.length ||
    providerIds.some((id) => !isProviderLaunchOptions(id, options[id])) ||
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
    providerEnabled: enabled,
    providerLaunchOptions: options,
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

/** Plans one normalized system-settings replacement as a single paced target update. */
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
  /** Normalized settings shared by renderer optimism and main persistence. */
  const normalizedSettings = normalizeSystemSettings({ ...command })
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
