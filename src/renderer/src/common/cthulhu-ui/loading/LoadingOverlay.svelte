<script lang="ts">
  import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  let {
    message = 'Loading...',
    testId,
    fullscreen = false
  } = $props<{
    message?: string
    testId?: string
    fullscreen?: boolean
  }>()

  const positionClass = $derived(fullscreen ? 'fixed inset-0' : 'absolute inset-0')
</script>

<div
  data-testid={testId}
  class={mergeClasses('cthulhuUiLoadingOverlay flex items-center justify-center', positionClass)}
>
  <div class="cthulhuUiLoadingOverlayContent flex flex-col items-center gap-3">
    <Spinner size={24} class="cthulhuUiLoadingOverlayIcon" />
    <p class="text-sm font-semibold">{message}</p>
  </div>
</div>

<style>
  .cthulhuUiLoadingOverlay {
    z-index: var(--z-modal);
    background-color: var(--background);
  }

  /* The blank backdrop covers the screen at once; the spinner and message wait out quick loads, then fade in. */
  .cthulhuUiLoadingOverlayContent {
    color: var(--ui-secondary-text);
    animation: cthulhuUiLoadingOverlayContentFadeIn 500ms ease-in 500ms both;
  }

  /* Fades the delayed spinner and message in from transparent. */
  @keyframes cthulhuUiLoadingOverlayContentFadeIn {
    from {
      opacity: 0;
    }

    to {
      opacity: 1;
    }
  }

  .cthulhuUiLoadingOverlayIcon {
    color: var(--ui-secondary-icon-glyph);
  }
</style>
