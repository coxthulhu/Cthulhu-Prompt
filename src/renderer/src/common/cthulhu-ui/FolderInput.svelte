<script lang="ts">
  import { FolderOpen } from '@lucide/svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import { selectLibraryFolder } from '@renderer/data/Queries/LibraryDialog'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'

  /** Display and browse-button options for the compound folder field. */
  type Props = {
    value?: string
    buttonText?: string
    buttonTestId?: string
    ariaLabel?: string
    inputId?: string
    inputTestId?: string
    inputAriaLabel?: string
    inputAriaDescribedby?: string
    class?: string
    disabled?: boolean
  }

  /** Bound folder path and presentation options supplied by the containing form. */
  let {
    value = $bindable(''),
    buttonText = 'Browse',
    buttonTestId,
    ariaLabel,
    inputId,
    inputTestId,
    inputAriaLabel = 'Selected folder',
    inputAriaDescribedby,
    class: className,
    disabled = false
  }: Props = $props()

  /** Whether the native folder picker is currently open. */
  let isBrowsing = $state(false)

  /** Copies the selected folder into the field and disables Browse while the dialog is open. */
  const handleBrowse = async () => {
    isBrowsing = true
    try {
      const path = await runIpcBestEffort(selectLibraryFolder, () => null)
      if (path !== null) value = path
    } finally {
      isBrowsing = false
    }
  }
</script>

<!-- Disabled path display paired with the native folder-picker action. -->
<div class={mergeClasses('cthulhuUiFolderInput flex min-w-0 gap-2', className)}>
  <TextInput
    id={inputId}
    class="min-w-0 flex-1"
    {value}
    aria-label={inputAriaLabel}
    aria-describedby={inputAriaDescribedby}
    data-testid={inputTestId}
    placeholder="Select a folder..."
    disabled
  />
  <Button
    icon={FolderOpen}
    text={buttonText}
    disabled={disabled || isBrowsing}
    class="shrink-0"
    testId={buttonTestId}
    aria-label={ariaLabel}
    onclick={handleBrowse}
  />
</div>
