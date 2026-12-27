<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & {
    /** Image URL, such as an imported SVG. */
    src: string
    /** Image width in pixels. Adjust it so logos with different margins in their files look the same size. */
    logoWidth?: number
    /** Shows the logo gray and dimmed, for something that is turned off. */
    disabled?: boolean
  }

  let { src, logoWidth = 24, disabled = false, class: className, ...restProps }: Props = $props()
</script>

<!-- Image counterpart of the standard IconCell. The logo is decorative, so name it in the text beside it. -->
<span
  class={mergeClasses('cthulhuUiLogoCell', className)}
  data-disabled={disabled ? 'true' : 'false'}
  {...restProps}
>
  <img {src} alt="" class="cthulhuUiLogoCellImage" style:width={`${logoWidth}px`} />
</span>

<style>
  /* An image wider than the cell loses only its empty margins. */
  .cthulhuUiLogoCell {
    align-items: center;
    display: flex;
    flex: 0 0 34px;
    height: 34px;
    justify-content: center;
    overflow: hidden;
    width: 34px;
  }

  .cthulhuUiLogoCellImage {
    flex: none;
    max-width: none;
  }

  .cthulhuUiLogoCell[data-disabled='true'] .cthulhuUiLogoCellImage {
    filter: grayscale(1);
    opacity: 0.5;
  }
</style>
