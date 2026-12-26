<script lang="ts">
  import '@renderer/common/cthulhu-ui/buttons/button.css'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /** A single line of sensitive text and its non-sensitive field name. */
  type Props = {
    text: string
    label?: string
    class?: string
    testId?: string
  }

  /** The field name identifies the toggle even when the value is hidden. */
  let { text, label = 'text', class: className, testId }: Props = $props()

  /** Associate the revealed text with this button's accessible description. */
  const valueId = $props.id()
  /** Only an explicit activation puts a copy of the current value on screen. */
  let visibleText = $state<string>()
  /** Width in ems keeps the substitute proportional to the inherited font size. */
  let placeholderWidth = $state(0)

  /** On attachment and each text change, conceal the value and measure it outside the DOM. */
  function measurePlaceholder(button: HTMLButtonElement): void {
    visibleText = undefined
    /** Use the same typography as the surrounding line without drawing the value. */
    const style = window.getComputedStyle(button)
    /** Canvas text metrics require no rendered copy of the sensitive text. */
    const context = new OffscreenCanvas(1, 1).getContext('2d')!
    context.font = style.font
    context.letterSpacing = style.letterSpacing
    placeholderWidth = context.measureText(text).width / parseFloat(style.fontSize)
  }
</script>

<!-- BlurredText keeps the focus outline sharp and blurs only unrelated filler characters. -->
<button
  {@attach measurePlaceholder}
  type="button"
  class={mergeClasses('cthulhuUiButtonBase cthulhuUiBlurredText whitespace-nowrap', className)}
  data-testid={testId}
  aria-label={`Show ${label}`}
  aria-pressed={visibleText !== undefined}
  aria-describedby={visibleText === undefined ? undefined : valueId}
  onclick={() => { visibleText = visibleText === undefined ? text : undefined }}
  onblur={() => { visibleText = undefined }}
>
  {#if visibleText === undefined}
    <span
      class="cthulhuUiBlurredTextPlaceholder overflow-hidden select-none"
      style:width="{placeholderWidth}em"
      aria-hidden="true"
    >{'Sample'.repeat(Math.ceil(placeholderWidth))}</span>
  {:else}
    <span id={valueId}>{visibleText}</span>
  {/if}
</button>

<style>
  .cthulhuUiBlurredText {
    color: var(--ui-secondary-text);
  }

  .cthulhuUiBlurredText:is(:hover, :focus-visible) {
    color: var(--ui-normal-text);
  }

  .cthulhuUiBlurredTextPlaceholder {
    filter: blur(0.2em);
  }
</style>
