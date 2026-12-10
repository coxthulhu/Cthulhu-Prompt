<script lang="ts">
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import { Copy, CopyMinus, Layers } from '@lucide/svelte'

  type Props = {
    draftText: string
    copyText?: string
    onRulesetSelect?: () => void
    /** Opens the ruleset picker that copies as soon as a ruleset is chosen; resolves whether it copied. */
    onCopyWithRuleset?: () => Promise<boolean>
    // The prompt's ruleset decision controls whether Copy first copies without a ruleset.
    rulesetSelectionState?: 'not-selected' | 'no-ruleset' | 'selected'
    copyLabel?: string
    copyTitle?: string
    onCopySuccess?: () => void | Promise<void>
    /** Confirms prompt workflow changes before copying. */
    onBeforeCopy?: () => Promise<boolean>
  }

  let {
    draftText,
    copyText,
    onRulesetSelect,
    onCopyWithRuleset,
    // Ruleset editors omit Copy with Ruleset and keep the standard Copy with this default state.
    rulesetSelectionState = 'not-selected',
    copyLabel = 'Copy Task',
    copyTitle = 'Copy Task',
    onCopySuccess,
    onBeforeCopy
  }: Props = $props()

  /** Undecided prompts copy without a ruleset, which records No ruleset and turns this into the standard Copy. */
  const isCopyWithoutRuleset = $derived(onCopyWithRuleset !== undefined && rulesetSelectionState === 'not-selected')
</script>

<IconButtonBar>
  <CopyButton
    text={copyText ?? draftText}
    icon={isCopyWithoutRuleset ? CopyMinus : Copy}
    label={isCopyWithoutRuleset ? 'Copy without Ruleset' : copyLabel}
    title={isCopyWithoutRuleset ? 'Copy without Ruleset' : copyTitle}
    hoverVariant="accent"
    testId="prompt-copy-button"
    onCopied={onCopySuccess}
    {onBeforeCopy}
  />
  {#if onCopyWithRuleset}
    <!-- Shows the same copied state as Copy once its dialog finishes copying. -->
    <CopyButton
      copy={onCopyWithRuleset}
      icon={CopyLayersIcon}
      label="Copy with Ruleset"
      title="Copy with Ruleset"
      testId="prompt-copy-with-ruleset-button"
    />
  {/if}
  {#if onRulesetSelect}
    <IconButton
      icon={Layers}
      label="Set Ruleset"
      title="Set Ruleset"
      testId="prompt-ruleset-button"
      onclick={onRulesetSelect}
    />
  {/if}
</IconButtonBar>
