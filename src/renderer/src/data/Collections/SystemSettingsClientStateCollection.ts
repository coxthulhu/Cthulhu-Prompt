import { createCollection, localOnlyCollectionOptions } from '@tanstack/svelte-db'
import type { SystemSettingsFormData } from '@renderer/data/UiState/client-state/SystemSettingsFormat'

/** Singleton key for renderer-session system-settings state. */
export const SYSTEM_SETTINGS_CLIENT_STATE_ID = 'system-settings-client-state'

/** Renderer-session client state for editable system settings inputs. */
export type SystemSettingsClientStateRecord = SystemSettingsFormData & {
  id: typeof SYSTEM_SETTINGS_CLIENT_STATE_ID
}

/** Local-only renderer-session state for system settings. */
export const systemSettingsClientStateCollection = createCollection(
  localOnlyCollectionOptions<SystemSettingsClientStateRecord>({
    id: 'system-settings-client-state',
    getKey: (clientState) => clientState.id
  })
)
