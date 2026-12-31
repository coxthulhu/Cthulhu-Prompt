import {
  SYSTEM_SETTINGS_ID,
  type AutosavedSystemSettings
} from '@shared/domain/settings/SystemSettings'
import {
  planSetSystemSettingsDomainMutation,
  type SetProviderSettingsDomainCommand
} from '@shared/domain/settings/SystemSettingsDomainMutations'
import type { ProviderLaunchOptions } from '@shared/domain/settings/ProviderLaunchOptions'
import type { ProviderId } from '@shared/runtime/Providers'
import { mutatePacedRendererDomainMutation, runImmediateRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'

/** Apply provider preferences immediately, independently of the autosaved form. */
function saveProviderSettings(command: SetProviderSettingsDomainCommand): Promise<void> {
  return runImmediateRendererDomainMutation({
    mutation: { command, plan: planSetSystemSettingsDomainMutation },
    ipc: { channel: 'update-system-settings' },
    renderer: {}
  })
}

/** Main starts a refresh when this update enables an installed provider. */
export function setProviderEnabled(id: ProviderId, enabled: boolean): Promise<void> {
  return saveProviderSettings({ providerId: id, enabled })
}

/** Commit only the selected provider's draft and let the dialog await persistence. */
export function saveProviderLaunchOptions(id: ProviderId, options: ProviderLaunchOptions): Promise<void> {
  return saveProviderSettings({ providerId: id, launchOptions: options })
}

/** Inputs used to enqueue the latest valid form values. */
type PacedSystemSettingsUpdateOptions = Pick<
  Parameters<typeof mutatePacedRendererDomainMutation<AutosavedSystemSettings>>[0]['pacing'],
  'debounceMs' | 'validateBeforeEnqueue'
> & {
  systemSettings: AutosavedSystemSettings
  mutateClientState: Parameters<
    typeof mutatePacedRendererDomainMutation<AutosavedSystemSettings>
  >[0]['renderer']['mutate']
}

/** Enqueues a validated system-settings command and its renderer-only form changes. */
export const mutatePacedSystemSettingsAutosaveUpdate = ({
  systemSettings,
  debounceMs,
  mutateClientState,
  validateBeforeEnqueue
}: PacedSystemSettingsUpdateOptions): void => {
  mutatePacedRendererDomainMutation({
    mutation: {
      command: systemSettings,
      plan: planSetSystemSettingsDomainMutation
    },
    ipc: { channel: 'update-system-settings' },
    renderer: {
      mutate: mutateClientState
    },
    pacing: {
      target: { entityType: 'systemSettings', id: SYSTEM_SETTINGS_ID },
      debounceMs,
      validateBeforeEnqueue
    }
  })
}
