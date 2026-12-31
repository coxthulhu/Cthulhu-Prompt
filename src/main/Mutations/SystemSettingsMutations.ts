import {
  parseSetSystemSettingsDomainCommand,
  planSetSystemSettingsDomainMutation
} from '@shared/domain/settings/SystemSettingsDomainMutations'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { refreshEnabledProviders } from '../updates/Providers'
import { handleDomainMutationRequest, withMainDomainMutation } from './DomainMutation'

/** Registers immediate and autosaved system-settings changes. */
export const setupSystemSettingsMutationHandlers = (): void => {
  handleDomainMutationRequest(
    'update-system-settings',
    parseSetSystemSettingsDomainCommand,
    /** Read both values inside the queue so another settings change cannot intervene. */
    ({ command, expectations }, sender) => withMainDomainMutation(async (commit) => {
      /** Compare against the last committed provider preferences. */
      const before = getRequiredSystemSettingsEntry().committed.providerEnabled
      /** Only a successful save can start a provider refresh. */
      const result = await commit(planSetSystemSettingsDomainMutation, command, { expectations })
      if (result.success) {
        refreshEnabledProviders(before, getRequiredSystemSettingsEntry().committed.providerEnabled)
      }
      return result
    }, sender)
  )
}
