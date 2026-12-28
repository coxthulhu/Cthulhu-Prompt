import {
  ATTACHED_NOTE_LINE_RESERVE,
  MIN_ATTACHED_NOTE_RESERVED_LINES,
  MAX_ATTACHED_NOTE_RESERVED_LINES,
  MAX_PROMPT_EDITOR_MAX_LINES,
  MAX_PROMPT_EDITOR_MIN_LINES,
  MAX_PROMPT_FONT_SIZE,
  MIN_PROMPT_EDITOR_MAX_LINES,
  MIN_PROMPT_EDITOR_MIN_LINES,
  MIN_PROMPT_FONT_SIZE,
  type SystemSettings,
  type NewPromptFocus,
  type UpdateChannel
} from '@shared/domain/settings/SystemSettings'

export type SystemSettingsFormData = {
  /** Provider toggles are edited alongside the other application preferences. */
  providerEnabled: SystemSettings['providerEnabled']
  promptFontSizeInput: string
  promptEditorMinLinesInput: string
  promptEditorMaxLinesInput: string
  /** Editable note line reservation. */
  attachedNoteReservedLinesInput: string
  showLineNumbers: boolean
  /** Selected creation focus in the settings form. */
  newPromptFocus: NewPromptFocus
  /** Current automatic-update selection in the settings form. */
  automaticUpdates: boolean
  /** Current update channel selection in the settings form. */
  updateChannel: UpdateChannel
}

export type SystemSettingsValidation = {
  fontSizeError: string | null
  minLinesError: string | null
  maxLinesError: string | null
  /** Range or shared-budget error for the note reserved lines. */
  noteReservedLinesError: string | null
}

const formatNumericInput = (value: number): string => {
  return String(value)
}

const normalizeNumericInput = (value: string): { parsed: number; rounded: number } => {
  const parsed = Number(value)
  return {
    parsed,
    rounded: Math.round(parsed)
  }
}

export const formatPromptFontSizeInput = (value: number): string => {
  return formatNumericInput(value)
}

export const formatPromptEditorMinLinesInput = (value: number): string => {
  return formatNumericInput(value)
}

export const formatPromptEditorMaxLinesInput = (value: number): string => {
  return formatNumericInput(value)
}

export const normalizePromptFontSizeInput = (
  value: string
): { parsed: number; rounded: number } => {
  return normalizeNumericInput(value)
}

export const normalizePromptEditorMinLinesInput = (
  value: string
): { parsed: number; rounded: number } => {
  return normalizeNumericInput(value)
}

export const normalizePromptEditorMaxLinesInput = (
  value: string
): { parsed: number; rounded: number } => {
  return normalizeNumericInput(value)
}

export const toSystemSettingsFormData = (
  settings: SystemSettings
): SystemSettingsFormData => ({
  providerEnabled: settings.providerEnabled,
  promptFontSizeInput: formatPromptFontSizeInput(settings.promptFontSize),
  promptEditorMinLinesInput: formatPromptEditorMinLinesInput(settings.promptEditorMinLines),
  promptEditorMaxLinesInput: formatPromptEditorMaxLinesInput(settings.promptEditorMaxLines),
  attachedNoteReservedLinesInput: String(settings.attachedNoteReservedLines),
  showLineNumbers: settings.showLineNumbers,
  newPromptFocus: settings.newPromptFocus,
  automaticUpdates: settings.automaticUpdates,
  updateChannel: settings.updateChannel
})

const validateFontSize = (value: string): string | null => {
  if (!value.trim()) {
    return 'Enter a font size.'
  }

  const { parsed } = normalizePromptFontSizeInput(value)

  if (!Number.isFinite(parsed)) {
    return 'Font size must be a number.'
  }

  if (parsed < MIN_PROMPT_FONT_SIZE || parsed > MAX_PROMPT_FONT_SIZE) {
    return `Use a value between ${MIN_PROMPT_FONT_SIZE} and ${MAX_PROMPT_FONT_SIZE}.`
  }

  return null
}

const validateMinLines = (value: string): string | null => {
  if (!value.trim()) {
    return 'Enter a minimum line count.'
  }

  const { parsed } = normalizePromptEditorMinLinesInput(value)

  if (!Number.isFinite(parsed)) {
    return 'Minimum line count must be a number.'
  }

  if (parsed < MIN_PROMPT_EDITOR_MIN_LINES || parsed > MAX_PROMPT_EDITOR_MIN_LINES) {
    return `Use a value between ${MIN_PROMPT_EDITOR_MIN_LINES} and ${MAX_PROMPT_EDITOR_MIN_LINES}.`
  }

  return null
}

const validateMaxLines = (value: string): string | null => {
  if (!value.trim()) {
    return 'Enter a maximum line count.'
  }

  const { parsed } = normalizePromptEditorMaxLinesInput(value)

  if (!Number.isFinite(parsed)) {
    return 'Maximum line count must be a number.'
  }

  if (parsed < MIN_PROMPT_EDITOR_MAX_LINES || parsed > MAX_PROMPT_EDITOR_MAX_LINES) {
    return `Use a value between ${MIN_PROMPT_EDITOR_MAX_LINES} and ${MAX_PROMPT_EDITOR_MAX_LINES}.`
  }

  return null
}

// Keep these messages stable because the settings screen renders them directly.
export const getSystemSettingsValidation = (
  formData: SystemSettingsFormData
): SystemSettingsValidation => {
  /** Validate both fields before comparing their rounded persisted values. */
  let maxLinesError = validateMaxLines(formData.promptEditorMaxLinesInput)
  /** Note reservation shares the numeric settings convention and reports its own range. */
  let noteReservedLinesError = !formData.attachedNoteReservedLinesInput.trim()
    ? 'Enter a note reserved line count.'
    : !Number.isFinite(Number(formData.attachedNoteReservedLinesInput))
      ? 'Note reserved line count must be a number.'
      : Number(formData.attachedNoteReservedLinesInput) < MIN_ATTACHED_NOTE_RESERVED_LINES ||
          Number(formData.attachedNoteReservedLinesInput) > MAX_ATTACHED_NOTE_RESERVED_LINES
        ? `Use a value between ${MIN_ATTACHED_NOTE_RESERVED_LINES} and ${MAX_ATTACHED_NOTE_RESERVED_LINES}.`
        : null
  if (!maxLinesError && !noteReservedLinesError &&
    Math.round(Number(formData.promptEditorMaxLinesInput)) < Math.round(Number(formData.attachedNoteReservedLinesInput)) + ATTACHED_NOTE_LINE_RESERVE) {
    maxLinesError = 'Use at least 5 more lines than the attached note reserved lines.'
    noteReservedLinesError = 'Use at least 5 fewer lines than the shared editor maximum.'
  }
  return {
    fontSizeError: validateFontSize(formData.promptFontSizeInput),
    minLinesError: validateMinLines(formData.promptEditorMinLinesInput),
    maxLinesError,
    noteReservedLinesError
  }
}
