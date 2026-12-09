<script lang="ts">
  import type { LucideProps } from '@lucide/svelte'

  /** Copy with Instruction Set glyph: Lucide's Copy back sheet behind a two-layer Layers stack in place of the front sheet. */
  let { size = 24, class: className, ...rest }: LucideProps = $props()
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  class={['lucide-copy-layers', className]}
  {...rest}
>
  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  <path d="M15.83 8.18a2 2 0 0 0-1.66 0L8.6 10.78a1 1 0 0 0 0 1.83l5.58 2.6a2 2 0 0 0 1.66 0l5.58-2.6a1 1 0 0 0 0-1.83z" />
  <path d="M8 16.5a1 1 0 0 0 .58.91l5.6 2.6a2 2 0 0 0 1.65 0l5.58-2.6A1 1 0 0 0 22 16.5" />
</svg>
