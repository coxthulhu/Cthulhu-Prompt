<script lang="ts">
  import { Check, Plus, SlidersHorizontal, Trash2 } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import LabeledField from '@renderer/common/cthulhu-ui/forms/LabeledField.svelte'
  import LabeledTextField from '@renderer/common/cthulhu-ui/forms/LabeledTextField.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import type { LlmProvider } from './llmProviders'

  /** Preview the selected provider's launch settings until the dialog closes. */
  let { provider, onclose }: { provider: LlmProvider; onclose: () => void } = $props()
  /** Arguments are local to this opening of the dialog. */
  let launchArguments = $state('')
  /** Each draft object keeps its inputs together when another row is removed. */
  let environment = $state<{ name: string; value: string }[]>([])
</script>

<!-- Closing unmounts the draft. Provider settings cannot be saved yet. -->
<Dialog
  open
  class="w-full max-w-[720px]"
  icon={SlidersHorizontal}
  title={`${provider.name} Advanced Options`}
  subtitle={`Used each time Cthulhu Prompt starts ${provider.cliName}.`}
  submitText="Save Changes"
  submitIcon={Check}
  submitDisabled
  submitOnEnter={false}
  scrollBody
  oncancel={onclose}
>
  <div class="grid min-w-0 gap-[17px] px-4 py-4">
    <LabeledTextField
      id="launch-arguments"
      title="Launch Arguments"
      help="Separate arguments with spaces."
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
  </div>
</Dialog>
