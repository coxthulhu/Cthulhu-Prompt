<script lang="ts">
  import { ClipboardCheck, Copy, type LucideIcon } from '@lucide/svelte'
  import IconButton, { type IconButtonHoverVariant } from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'

  type Props = {
    /** Text the built-in copy writes; omitted when `copy` performs the copy. */
    text?: string
    /** Replaces the built-in copy, such as one finished in a dialog; resolves whether anything was copied. */
    copy?: () => Promise<boolean>
    /** Glyph shown until a copy succeeds, and again once the copied state resets. */
    icon?: LucideIcon
    /** Disables the underlying icon action without touching clipboard state. */
    disabled?: boolean
    label?: string
    copiedLabel?: string
    title?: string
    copiedTitle?: string
    resetDelayMs?: number
    hoverVariant?: IconButtonHoverVariant
    class?: string
    iconClass?: string
    testId?: string
    onCopied?: () => void | Promise<void>
    /** Allows the caller to confirm copying before touching the clipboard. */
    onBeforeCopy?: () => Promise<boolean>
  }

  let {
    text,
    copy,
    icon = Copy,
    disabled = false,
    label = 'Copy',
    copiedLabel = 'Copied',
    title = label,
    copiedTitle = copiedLabel,
    resetDelayMs = 1500,
    hoverVariant = 'neutral',
    class: className,
    iconClass,
    testId,
    onCopied,
    onBeforeCopy
  }: Props = $props()

  let isCopied = $state(false)
  let resetTimeoutId: number | null = null

  const clearResetTimeout = () => {
    if (resetTimeoutId == null) {
      return
    }

    window.clearTimeout(resetTimeoutId)
    resetTimeoutId = null
  }

  /** Writes the text after any confirmation and reports whether it was copied. */
  const copyText = async (): Promise<boolean> => {
    if (onBeforeCopy && !(await onBeforeCopy())) return false
    await window.navigator.clipboard.writeText(text!)
    return true
  }

  const handleClick = async () => {
    if (!(await (copy ?? copyText)())) return
    isCopied = true

    clearResetTimeout()

    resetTimeoutId = window.setTimeout(() => {
      isCopied = false
      resetTimeoutId = null
    }, resetDelayMs)

    await onCopied?.()
  }

  // Side effect cleanup: clear the copied-state timer if the button unmounts.
  $effect(() => {
    return () => {
      clearResetTimeout()
    }
  })
</script>

<IconButton
  {disabled}
  icon={isCopied ? ClipboardCheck : icon}
  label={isCopied ? copiedLabel : label}
  title={isCopied ? copiedTitle : title}
  {hoverVariant}
  class={className}
  {iconClass}
  {testId}
  onclick={handleClick}
/>
