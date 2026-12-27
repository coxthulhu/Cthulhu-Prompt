<script lang="ts">
  import { X, type LucideIcon } from '@lucide/svelte'
  import { tick, type Snippet } from 'svelte'
  import Button, { type ButtonVariant } from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import Popup from '@renderer/common/cthulhu-ui/dialogs/Popup.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /** Dialog content and footer actions presented by the shared Popup base. */
  type Props = {
    open?: boolean
    icon: LucideIcon
    title: string
    subtitle?: string
    submitText: string
    cancelText?: string
    showCloseButton?: boolean
    showSubmitButton?: boolean
    /** Allows informational dialogs to omit the footer Cancel action. */
    showCancelButton?: boolean
    /** Keeps long content scrollable within the available dialog height. */
    scrollBody?: boolean
    /** 'hidden' preserves divider space without drawing the lines; false removes them. */
    showSeparators?: boolean | 'hidden'
    closeOnOutsideClick?: boolean
    submitDisabled?: boolean
    /** Lets Enter in the dialog's only text field confirm; false makes the user reach the primary action. */
    submitOnEnter?: boolean
    cancelDisabled?: boolean
    /** Why the last submission failed, shown above the primary action. Clear it on the next edit or attempt. */
    submitError?: string | null
    submitErrorTestId?: string
    submitTestId?: string
    cancelTestId?: string
    class?: string
    children?: Snippet
    /** Additional footer actions placed before the primary action. */
    secondaryActions?: Snippet
    submitVariant?: ButtonVariant
    // Optional leading icon for the primary action.
    submitIcon?: LucideIcon
    oncancel?: () => void
    onsubmit?: () => void
    /** Receives Close, X, and Escape requests instead of closing, so the owner can confirm first. */
    onrequestclose?: () => void
  }

  /** Reactive dialog content, actions, and cancellation state. */
  let {
    open = $bindable(false),
    icon: Icon,
    title,
    subtitle,
    submitText,
    cancelText = 'Cancel',
    showCloseButton = true,
    showSubmitButton = true,
    showCancelButton = true,
    scrollBody = false,
    showSeparators = true,
    closeOnOutsideClick = false,
    submitDisabled = false,
    submitOnEnter = true,
    cancelDisabled = false,
    submitError = null,
    submitErrorTestId,
    submitTestId,
    cancelTestId,
    class: className,
    children: body,
    secondaryActions,
    submitVariant = 'accent',
    submitIcon,
    oncancel,
    onsubmit,
    onrequestclose
  }: Props = $props()

  /** Invokes the primary action only while submission is enabled. */
  const submitDialog = () => {
    if (submitDisabled) {
      return
    }

    onsubmit?.()
  }

  /** Body whose enabled, tabbable controls are the dialog's fields. */
  let bodyElement = $state<HTMLDivElement>()
  /** Footer whose last enabled action takes focus when the dialog has no fields. */
  let footerElement = $state<HTMLDivElement>()

  /** Enabled body controls that Tab can reach, in document order. */
  const getFields = (): HTMLElement[] =>
    [...(bodyElement?.querySelectorAll<HTMLElement>('input, textarea, select, button, [tabindex]') ?? [])]
      .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled'))

  /** Whether a field accepts typed text. */
  const isTextField = (element: HTMLElement): element is HTMLInputElement | HTMLTextAreaElement =>
    element.matches('input[type="text"], textarea')

  /** Focuses the first text field with its text selected, else the first field, else the primary or closing action. */
  const focusInitialControl = (): void => {
    /** Fields present once the opened dialog has rendered. */
    const fields = getFields()
    /** Footer order ends with the confirmation action, so the last enabled button is it or Close/Cancel. */
    const target = fields.find(isTextField) ?? fields[0] ??
      [...footerElement!.querySelectorAll<HTMLButtonElement>('button:enabled')].at(-1)
    target?.focus()
    if (target && isTextField(target)) target.select()
  }

  /** Confirms the dialog when Enter is pressed in its only field and that field is a text field. */
  const handleBodyKeydown = (event: KeyboardEvent): void => {
    if (!submitOnEnter || event.key !== 'Enter' || event.isComposing) return
    /** Buttons and options count as fields, so a text field with any of them never confirms on Enter. */
    const fields = getFields()
    if (fields.length !== 1 || event.target !== fields[0] || !isTextField(fields[0])) return
    event.preventDefault()
    submitDialog()
  }

  // Side effect: move focus into every opening of the dialog after its native modal has shown.
  $effect(() => {
    if (open) void tick().then(focusInitialControl)
  })
</script>

<!-- Dialog layout delegates all overlay and dismissal behavior to Popup. -->
<Popup
  bind:open
  {title}
  layerClass="cthulhuUiDialogLayer"
  class={mergeClasses(
    'cthulhuUiDialog flex flex-col pb-4',
    subtitle ? 'pt-[18px]' : 'pt-4',
    className
  )}
  closeDisabled={cancelDisabled}
  {closeOnOutsideClick}
  onclose={oncancel}
  {onrequestclose}
>
  {#snippet children(closeDialog)}
    {#snippet closeButton()}
      <IconButton icon={X} label="Close" disabled={cancelDisabled} onclick={closeDialog} />
    {/snippet}
    <div class="cthulhuUiDialogHeader" data-has-subtitle={subtitle ? 'true' : 'false'}>
      <Row
        variant="dialog-heading"
        icon={Icon}
        label={title}
        detail={subtitle}
        wrapDetail
        iconTestId="dialog-header-icon"
        detailTestId="dialog-subtitle"
        trailing={showCloseButton ? closeButton : undefined}
      />
    </div>

    {#if showSeparators}
      <Separator class="cthulhuUiDialogSeparator" data-hidden={showSeparators === 'hidden'} />
    {/if}

    {#if body}
      <!-- svelte-ignore a11y_no_static_element_interactions (Enter in the dialog's only text field confirms it.) -->
      <div
        bind:this={bodyElement}
        class="cthulhuUiDialogBody"
        data-scrollable={scrollBody}
        onkeydown={handleBodyKeydown}
      >
        {@render body()}
      </div>
    {/if}

    {#if showSeparators}
      <Separator class="cthulhuUiDialogSeparator" data-hidden={showSeparators === 'hidden'} />
    {/if}

    <div bind:this={footerElement} class="cthulhuUiDialogFooter">
      {#if showCancelButton}
        <Button
          text={cancelText}
          disabled={cancelDisabled}
          testId={cancelTestId}
          onclick={closeDialog}
        />
      {/if}
      {#if secondaryActions}
        {@render secondaryActions()}
      {/if}
      {#if showSubmitButton}
        <FloatingValidationMessage message={submitError} placement="above-right" textTestId={submitErrorTestId}>
          <Button
            icon={submitIcon}
            text={submitText}
            disabled={submitDisabled}
            variant={submitVariant}
            testId={submitTestId}
            onclick={submitDialog}
          />
        </FloatingValidationMessage>
      {/if}
    </div>
  {/snippet}
</Popup>

<style>
  :global(.cthulhuUiDialogSeparator[data-hidden='true']) {
    visibility: hidden;
  }

  .cthulhuUiDialogHeader {
    min-width: 0;
    padding: 0 20px 12px;
  }

  .cthulhuUiDialogHeader[data-has-subtitle='true'] {
    padding-bottom: 16px;
  }

  .cthulhuUiDialogBody {
    min-width: 0;
    padding-inline: 16px;
  }

  .cthulhuUiDialogBody[data-scrollable='true'] {
    min-height: 0;
    overflow-y: auto;
  }

  .cthulhuUiDialogFooter {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    min-width: 0;
    padding: 16px 16px 0;
  }

  /* The error's anchor keeps the primary action from shrinking, like the other footer buttons. */
  .cthulhuUiDialogFooter > :global(.cthulhuUiFloatingValidationMessage) {
    flex: none;
  }
</style>
