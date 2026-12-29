<script lang="ts">
  import { Check, Plus, SlidersHorizontal, Trash2 } from '@lucide/svelte'
  import { untrack } from 'svelte'
  import { providerLaunchError } from '@shared/domain/settings/ProviderLaunchOptions'
  import { getSystemSettingsContext } from '@renderer/app/systemSettingsContext'
  import { saveProviderLaunchOptions } from '@renderer/data/Mutations/SystemSettingsMutations'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import LabeledField from '@renderer/common/cthulhu-ui/forms/LabeledField.svelte'
  import LabeledTextField from '@renderer/common/cthulhu-ui/forms/LabeledTextField.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import MessageRow from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import type { LlmProvider } from './llmProviders'

  /** Edit only the selected provider until Save Changes commits the draft. */
  let { provider, onclose }: { provider: LlmProvider; onclose: () => void } = $props()
  /** Shared preferences reflect saves from every window. */
  const settings = getSystemSettingsContext()
  /** Capture this opening's values so closing without saving discards all edits. */
  const saved = untrack(() => settings.providerLaunchOptions[provider.id])
  /** Compare the draft and incoming settings against the same opening snapshot. */
  const savedJson = JSON.stringify(saved)
  /** Retain the original quoting for editing. */
  let launchArguments = $state(saved.launchArguments)
  /** Clone each row so editing it cannot change the saved options. */
  let environment = $state(saved.environment.map((variable) => ({ ...variable })))
  /** Trim only names and send plain objects through the settings command. */
  const options = $derived({
    launchArguments,
    environment: environment.map(({ name, value }) => ({ name: name.trim(), value }))
  })
  /** Explain invalid input before allowing a save. */
  const error = $derived(providerLaunchError(provider.id, options))
  /** Prevent additional edits while waiting for the settings commit. */
  let saving = $state(false)
  /** Keep the draft available for retry after a failed write. */
  let saveError = $state<string | null>(null)

  // Discard a stale draft if another window changes this provider's launch settings.
  $effect(() => {
    if (!saving && JSON.stringify(settings.providerLaunchOptions[provider.id]) !== savedJson) onclose()
  })

  /** Close only after main has accepted the new options. */
  async function save(): Promise<void> {
    saving = true
    saveError = null
    try {
      await saveProviderLaunchOptions(provider.id, options)
      onclose()
      void window.providers.run(provider.id, 'checkAccount')
    } catch {
      saveError = 'Could not save advanced options. Try again.'
      saving = false
    }
  }
</script>

<!-- Closing unmounts the draft without changing the next launch. -->
<Dialog
  open
  class="w-full max-w-[720px]"
  icon={SlidersHorizontal}
  title={`${provider.name} Advanced Options`}
  subtitle={`Used when starting ${provider.cliName}, except during installation and update verification.`}
  submitText="Save Changes"
  submitIcon={Check}
  submitDisabled={saving || !!error || JSON.stringify(options) === savedJson}
  submitError={saveError}
  cancelDisabled={saving}
  onsubmit={save}
  submitOnEnter={false}
  scrollBody
  oncancel={onclose}
>
  <div class="grid min-w-0 gap-[17px] px-4 py-4" inert={saving}>
    <LabeledTextField
      id="launch-arguments"
      title="Launch Arguments"
      help="Separate arguments with spaces. Use double quotes around values that contain spaces."
      bind:value={launchArguments}
      placeholder="Arguments..."
    />
    <LabeledField title="Environment Variables" help="Override or add to your system's environment variables.">
      {#snippet action()}
        <Button
          icon={Plus}
          text="Add Variable"
          appearance="outline"
          onclick={() => environment.push({ name: '', value: '' })}
        />
      {/snippet}
      {#if environment.length}
        <div class="grid gap-2">
          {#each environment as variable, index (variable)}
            <div class="flex min-w-0 items-center gap-2">
              <TextInput
                class="w-[240px]"
                bind:value={variable.name}
                aria-label={`Variable ${index + 1} name`}
                placeholder="Name..."
                autocomplete="off"
                spellcheck="false"
              />
              <TextInput
                class="flex-1"
                bind:value={variable.value}
                aria-label={`Variable ${index + 1} value`}
                placeholder="Value..."
                autocomplete="off"
                spellcheck="false"
              />
              <IconButton
                icon={Trash2}
                label={`Remove ${variable.name || `variable ${index + 1}`}`}
                title="Remove"
                hoverVariant="danger"
                onclick={() => environment.splice(index, 1)}
              />
            </div>
          {/each}
        </div>
      {/if}
    </LabeledField>
    {#if error}
      <MessageRow role="alert" variant="danger" text={error} />
    {/if}
    <MessageRow variant="warning" text="Launch arguments and environment variables are stored unencrypted." />
  </div>
</Dialog>
