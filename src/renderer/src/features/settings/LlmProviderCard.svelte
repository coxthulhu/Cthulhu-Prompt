<script lang="ts">
  import { Download, Loader, LogIn, LogOut, RefreshCw, SlidersHorizontal } from '@lucide/svelte'
  import BlurredText from '@renderer/common/cthulhu-ui/buttons/BlurredText.svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import CardSurface from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import LogoCell from '@renderer/common/cthulhu-ui/layout/LogoCell.svelte'
  import MessageRow from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SeparatorDot from '@renderer/common/cthulhu-ui/layout/SeparatorDot.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import LlmAdvancedOptionsDialog from './LlmAdvancedOptionsDialog.svelte'
  import { getProviderStatus, type LlmProvider } from './llmProviders'

  /** One provider's installation, account and model availability. */
  let { provider }: { provider: LlmProvider } = $props()
  /** Keep the three rows visible even before setup data is available. */
  const setup = $derived(provider.setup)
  /** A refresh checks all three rows together. */
  const checking = $derived(setup?.task === 'checking')
  /** Both installation actions reflect the same task. */
  const installing = $derived(setup?.task === 'installing')
  /** Mount a fresh draft each time Advanced Options opens. */
  let showAdvancedOptions = $state(false)
</script>

<!-- Disable each setup action individually so Advanced Options remains accessible. -->
<CardSurface role="group" aria-label={provider.name} data-testid={`llm-provider-${provider.id}`}>
  <Row variant="card-header" class="px-4 py-3.5" label={provider.name} trailingLayout="grouped">
    {#snippet leading()}
      <LogoCell src={provider.logo} logoWidth={provider.logoWidth} disabled={!setup?.enabled} />
    {/snippet}
    {#snippet detailExtra()}
      <span class="flex" aria-live="polite">
        <StatusIndicator {...getProviderStatus(provider)} size="large" />
      </span>
    {/snippet}
    {#snippet trailing()}
      {#if !setup?.cli}
        <Button
          icon={installing ? Loader : Download}
          text={installing ? 'Installing…' : 'Install & Log In'}
          variant="accent"
          busy={installing}
          disabled
        />
      {:else if !setup.account}
        <Button icon={LogIn} text="Log In" variant="accent" disabled />
      {/if}
      <Button
        icon={RefreshCw}
        text="Refresh"
        appearance="outline"
        busy={checking}
        disabled
        aria-label={`Refresh ${provider.name}`}
      />
      <ToggleButton testId={`llm-provider-${provider.id}-toggle`} pressed={setup?.enabled ?? false} disabled />
    {/snippet}
  </Row>
  <Separator />

  <Row
    class="p-4"
    label={provider.cliName}
    labelNote={setup?.cli?.version}
    loadingText={checking ? 'Loading installation…' : undefined}
    trailingLayout="grouped"
  >
    {#snippet detailExtra()}
      {#if setup?.cliError}
        <MessageRow variant="danger" text={setup.cliError} />
      {:else if setup?.cli}
        <Subtitle text={setup.cli.path} variant="path" />
      {:else}
        <Subtitle text={setup ? 'Not found on this computer.' : 'Coming soon'} />
      {/if}
    {/snippet}
    {#snippet trailing()}
      {#if !setup?.cli}
        <Button
          icon={installing ? Loader : Download}
          text={installing ? 'Installing…' : 'Install'}
          appearance="outline"
          busy={installing}
          disabled
        />
      {/if}
      <Button
        icon={SlidersHorizontal}
        text="Advanced Options"
        appearance="outline"
        aria-haspopup="dialog"
        onclick={() => { showAdvancedOptions = true }}
      />
    {/snippet}
  </Row>
  <Separator />

  <Row class="p-4" label="Account" loadingText={checking ? 'Loading account…' : undefined}>
    {#snippet detailExtra()}
      {#if setup?.accountError}
        <MessageRow variant="danger" text={setup.accountError} />
      {:else if setup?.account}
        <span class="flex flex-wrap items-center gap-x-2">
          <BlurredText text={setup.account.email} label={`${provider.name} account email`} />
          <SeparatorDot />
          <span>{setup.account.plan}</span>
        </span>
      {:else}
        <Subtitle text={setup ? 'Not logged in.' : 'Coming soon'} />
      {/if}
    {/snippet}
    {#snippet trailing()}
      {#if setup?.account}
        <Button icon={LogOut} text="Log Out" appearance="outline" disabled />
      {:else}
        <Button icon={LogIn} text="Log In" appearance="outline" disabled />
      {/if}
    {/snippet}
  </Row>
  <Separator />

  <Row
    class="p-4"
    label="Available Models"
    labelNote={setup?.models?.length.toString()}
    loadingText={checking ? 'Loading models…' : undefined}
  >
    {#snippet detailExtra()}
      {#if setup?.modelsError}
        <MessageRow variant="danger" text={setup.modelsError} />
      {:else if setup?.models}
        <span class="mt-1.5 flex flex-wrap gap-1.5">
          {#each setup.models as model (model)}
            <ValuePill variant="code" text={model} />
          {/each}
        </span>
      {:else}
        <Subtitle text={setup ? 'Unavailable' : 'Coming soon'} />
      {/if}
    {/snippet}
  </Row>
</CardSurface>

{#if showAdvancedOptions}
  <LlmAdvancedOptionsDialog {provider} onclose={() => { showAdvancedOptions = false }} />
{/if}
