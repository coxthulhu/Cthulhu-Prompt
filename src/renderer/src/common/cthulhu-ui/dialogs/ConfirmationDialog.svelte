<script lang="ts">
  import { Trash2, type LucideIcon } from '@lucide/svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import WarningBox from '@renderer/common/cthulhu-ui/layout/WarningBox.svelte'

  /** Shared confirmation with an optional typed confirmation word. */
  type Props = {
    open?: boolean
    title: string
    subtitle?: string
    description: string
    confirmText: string
    variant?: 'destructive' | 'informational'
    icon?: LucideIcon
    closeOnOutsideClick?: boolean
    /** Action completing "Type confirm to …"; when supplied, warns that it cannot be undone and gates confirmation. */
    typedConfirmationAction?: string
    confirmTestId?: string
    oncancel?: () => void
    onconfirm?: () => void
  }

  /** Caller-provided dialog content and actions. */
  let {
    open = $bindable(false),
    title,
    subtitle,
    description,
    confirmText,
    variant = 'destructive',
    icon = Trash2,
    closeOnOutsideClick = true,
    typedConfirmationAction,
    confirmTestId,
    oncancel,
    onconfirm
  }: Props = $props()

  /** Word the user must type to enable a gated confirmation. */
  const TYPED_CONFIRMATION_WORD = 'confirm'

  /** Text typed into the confirmation field during this opening of the dialog. */
  let typedConfirmation = $state('')
  /** Whether the typed text matches the confirmation word, ignoring case and surrounding spaces. */
  const isTypedConfirmationMatched = $derived(
    typedConfirmation.trim().toLowerCase() === TYPED_CONFIRMATION_WORD
  )

  // Side effect: require the word to be typed again after the dialog closes.
  $effect(() => {
    if (!open) typedConfirmation = ''
  })
</script>

<!-- Shared confirmation appearance and optional typed confirmation for irreversible actions. -->
<Dialog
  bind:open
  class="w-full max-w-[520px]"
  {icon}
  {title}
  {subtitle}
  submitText={confirmText}
  submitIcon={icon}
  submitDisabled={!!typedConfirmationAction && !isTypedConfirmationMatched}
  submitOnEnter={false}
  submitVariant={variant === 'destructive' ? 'danger' : 'accent'}
  submitTestId={confirmTestId}
  showSeparators={typedConfirmationAction || variant === 'informational' ? 'hidden' : false}
  {closeOnOutsideClick}
  scrollBody
  {oncancel}
  onsubmit={onconfirm}
>
  <div
    class="cthulhuUiConfirmationDialogContent"
    data-compact={variant === 'destructive' && !typedConfirmationAction}
  >
    {#if typedConfirmationAction}
      <WarningBox title="This cannot be undone" {description} />
      <label class="cthulhuUiConfirmationDialogTypedField">
        <span class="cthulhuUiConfirmationDialogTypedPrompt text-sm leading-5">
          Type
          <ValuePill variant="code" text={TYPED_CONFIRMATION_WORD} />
          to {typedConfirmationAction}.
        </span>
        <TextInput
          bind:value={typedConfirmation}
          autocomplete="off"
          spellcheck="false"
          placeholder={TYPED_CONFIRMATION_WORD}
        />
      </label>
    {:else}
      <p class="cthulhuUiConfirmationDialogMessage text-base">{description}</p>
    {/if}
  </div>
</Dialog>

<style>
  .cthulhuUiConfirmationDialogContent {
    display: grid;
    gap: 20px;
    min-width: 0;
    padding: 12px;
  }

  .cthulhuUiConfirmationDialogContent[data-compact='true'] {
    padding: 0 12px 4px;
  }

  .cthulhuUiConfirmationDialogMessage {
    color: var(--ui-normal-text);
    min-width: 0;
  }

  .cthulhuUiConfirmationDialogTypedField {
    display: grid;
    gap: 8px;
    min-width: 0;
  }

  .cthulhuUiConfirmationDialogTypedPrompt {
    color: var(--ui-secondary-text);
  }
</style>
