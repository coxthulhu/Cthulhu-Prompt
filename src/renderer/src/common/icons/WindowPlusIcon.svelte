<!-- A plain title bar and centered plus distinguish New Window from New Tab. -->
<script lang="ts">
  import type { LucideProps } from '@lucide/svelte'

  /** Use the same sizing and stroke props as the surrounding Lucide icons. */
  let { size = 24, strokeWidth = 2, class: className, ...rest }: LucideProps = $props()
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  class={['lucide-window-plus', className]}
  {...rest}
>
  <rect x="2" y="3" width="20" height="18" rx="2" />
  <path d="M2 8h20 M8.5 14.5h7 M12 11v7" />
</svg>
