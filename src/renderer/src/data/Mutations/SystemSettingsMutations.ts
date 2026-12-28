import {
  SYSTEM_SETTINGS_ID,
  type SystemSettings
} from '@shared/domain/settings/SystemSettings'
import { planSetSystemSettingsDomainMutation } from '@shared/domain/settings/SystemSettingsDomainMutations'
import type { ProviderLaunchOptions } from '@shared/domain/settings/ProviderLaunchOptions'
import type { ProviderId } from '@shared/runtime/Providers'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import { mutatePacedRendererDomainMutation, runImmediateRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'

/** Commit only the selected provider's draft and let the dialog await persistence. */
export function saveProviderLaunchOptions(id: ProviderId, options: ProviderLaunchOptions): Promise<void> {
  /** Include the latest settings, including any pending edits in the settings form. */
  const settings = systemSettingsCollection.get(SYSTEM_SETTINGS_ID)!
  /** Keep the other providers' options unchanged. */
  const command = { ...settings, providerLaunchOptions: { ...settings.providerLaunchOptions, [id]: options } }
  return runImmediateRendererDomainMutation({
    mutation: { command, plan: planSetSystemSettingsDomainMutation },
    ipc: { channel: 'update-system-settings' },
    renderer: {}
  })
}

/** Inputs used to enqueue one paced system-settings replacement. */
type PacedSystemSettingsUpdateOptions = Pick<
  Parameters<typeof mutatePacedRendererDomainMutation<SystemSettings>>[0]['pacing'],
  'debounceMs' | 'validateBeforeEnqueue'
> & {
  systemSettings: SystemSettings
  mutateClientState: Parameters<
    typeof mutatePacedRendererDomainMutation<SystemSettings>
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
