<script lang="ts">
  import { Download, LogIn, LogOut, RefreshCw, SlidersHorizontal, Trash2, X } from '@lucide/svelte'
  import type { SettingsSidebarModeData } from '@renderer/features/sidebar/sidebarModes.svelte'
  import { getSystemSettingsContext } from '@renderer/app/systemSettingsContext'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import { setProviderEnabled } from '@renderer/data/Mutations/SystemSettingsMutations'
  import BlurredText from '@renderer/common/cthulhu-ui/buttons/BlurredText.svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import CardSurface from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import LogoCell from '@renderer/common/cthulhu-ui/layout/LogoCell.svelte'
  import MessageRow from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SeparatorDot from '@renderer/common/cthulhu-ui/layout/SeparatorDot.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import ProgressBar from '@renderer/common/cthulhu-ui/loading/ProgressBar.svelte'
  import LlmAdvancedOptionsDialog from './LlmAdvancedOptionsDialog.svelte'
  import LlmProviderLoginDialog from './LlmProviderLoginDialog.svelte'
  import { getProviderStatus, type LlmProvider } from './llmProviders'

  /** One provider's managed installation and account controls. */
  let { provider, sidebarModeData }: { provider: LlmProvider; sidebarModeData: SettingsSidebarModeData } = $props()
  /** The card and sidebar enter the same refresh state immediately on enable. */
  const installation = $derived(sidebarModeData.providerState(provider.id))
  /** The shared preference survives removing the installation. */
  const settings = getSystemSettingsContext()
  /** Use the same validated preference as the sidebar. */
  const enabled = $derived(settings.providerEnabled[provider.id])
  /** Show the current version until a replacement is activated. */
  const cli = $derived(installation?.cli)
  /** Installation stages are owned by main and survive renderer reloads. */
  const stage = $derived(installation?.stage)
  /** Main rejects install requests until it has committed the enable switch. */
  const busy = $derived(!installation || !!stage || !!sidebarModeData.enabling[provider.id])
  /** The CLI row still allows installation or update without starting sign-in. */
  const action = $derived(!cli ? 'Install' : installation?.update ? 'Update' : undefined)
  /** Do not display stale account information while a provider is disabled. */
  const account = $derived(enabled ? installation?.account : undefined)
  /** Each row resumes independently when main publishes its result. */
  const refreshing = $derived(installation?.refreshing)
  /** Hide the previous account's catalog on disable or sign-out. */
  const models = $derived(account ? installation?.models : undefined)
  /** Login takes precedence over updates in the header only. */
  const quick = $derived(!cli ? 'Install and Login' : account === null ? 'Login' : account && installation?.update ? 'Update' : undefined)
  /** Confirm shared credential removal separately from uninstalling the CLI. */
  let confirmLogout = $state(false)
  /** Reflect the stage in the header while progress takes the place of the path. */
  const status = $derived(getProviderStatus(enabled, installation))
  /** Mount a fresh draft each time Advanced Options opens. */
  let showAdvancedOptions = $state(false)

  /** Keep this provider busy through the save, even when there is no CLI to refresh. */
  async function toggle(): Promise<void> {
    const { id } = provider
    const enabling = !enabled
    if (enabling) sidebarModeData.enabling[id] = true
    await runIpcBestEffort(() => setProviderEnabled(id, enabling))
    if (enabling) delete sidebarModeData.enabling[id]
  }

  /** Use the same units and precision as the application updater. */
  const amount = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`
</script>

<!-- Only this provider's controls are busy while its CLI changes. -->
<CardSurface role="group" aria-label={provider.name} data-testid={`llm-provider-${provider.id}`}>
  <Row variant="card-header" class="px-4 py-3.5" label={provider.name} trailingLayout="grouped">
    {#snippet leading()}
      <LogoCell src={provider.logo} logoWidth={provider.logoWidth} disabled={!enabled} />
    {/snippet}
    {#snippet detailExtra()}
      <span class="flex" aria-live="polite">
        <StatusIndicator {...status} size="large" />
      </span>
    {/snippet}
    {#snippet trailing()}
      {#if quick}
        <Button icon={quick === 'Login' ? LogIn : Download} text={quick} variant="accent" disabled={!enabled || busy}
          testId={`llm-provider-${provider.id}-quick-action`}
          onclick={() => window.providers.run(provider.id, !cli ? 'installAndLogin' : account ? 'install' : 'login')} />
      {/if}
      <Button
        icon={RefreshCw}
        text="Refresh"
        appearance="outline"
        busy={stage === 'Checking'}
        disabled={!enabled || busy}
        aria-label={`Refresh ${provider.name}`}
        onclick={() => window.providers.run(provider.id, 'refresh')}
      />
      <ToggleButton testId={`llm-provider-${provider.id}-toggle`} pressed={enabled} disabled={busy} onclick={toggle} />
    {/snippet}
  </Row>
  <Separator />

  <Row
    class="providerCli flex-wrap p-4"
    label={provider.cliName}
    labelNote={cli ? `v${cli.version}` : undefined}
    loadingText={refreshing?.cli ? 'Refreshing…' : undefined}
    trailingLayout="grouped"
    testId={`llm-provider-${provider.id}-cli`}
  >
    {#snippet labelAction()}
      {#if installation?.update && !refreshing?.cli}
        <span class="flex items-center gap-2 text-sm whitespace-nowrap text-[var(--ui-warning-icon-glyph)] tabular-nums">
          <SeparatorDot /> Update available to v{installation.update}
        </span>
      {/if}
    {/snippet}
    {#snippet detailExtra()}
      {#if stage === 'Downloading'}
        {@const transferred = installation?.transferred ?? 0}
        {@const total = installation?.total}
        <ProgressBar class="mt-1" ariaLabel={`${provider.name} download`}
          value={total ? Math.round(transferred / total * 100) : 0}
          label={total ? `${amount(transferred)} / ${amount(total)}` : amount(transferred)} />
      {:else if stage === 'Verifying' || stage === 'Extracting' || stage === 'Installing'}
        <ProgressBar class="mt-1" value={100} label={status.text} />
      {:else if cli}
        <Subtitle text={cli.path} variant="path" />
      {:else}
        <Subtitle text="Not installed." />
      {/if}
      {#if installation?.error && (!stage || refreshing)}
        <MessageRow class="mt-2" variant="danger" text={installation.error} />
      {/if}
    {/snippet}
    {#snippet trailing()}
      {#if stage === 'Downloading'}
        <Button icon={X} text="Cancel" appearance="outline" onclick={() => window.providers.run(provider.id, 'cancel')} />
      {:else if action}
        <Button icon={Download} text={action} appearance="outline" disabled={!enabled || busy}
          onclick={() => window.providers.run(provider.id, 'install')} />
      {/if}
      {#if cli}
        <Button icon={Trash2} text="Uninstall" appearance="outline" data-hover-variant="danger" disabled={busy}
          onclick={() => window.providers.run(provider.id, 'uninstall')} />
      {/if}
      <Button
        icon={SlidersHorizontal}
        text="Advanced Options"
        appearance="outline"
        disabled={busy}
        aria-haspopup="dialog"
        onclick={() => { showAdvancedOptions = true }}
      />
    {/snippet}
  </Row>
  <Separator />

  <Row class="p-4" label="Account" testId={`llm-provider-${provider.id}-account`}
    loadingText={refreshing?.account ? 'Refreshing…' : undefined}>
    {#snippet detailExtra()}
      <span class="flex min-w-0 flex-wrap items-center gap-2">
        {#if account}
          {#if account.name}
            <BlurredText text={account.name} label="account name" class="max-w-full overflow-hidden" />
            <SeparatorDot />
          {/if}
          <Subtitle text={account.plan ?? 'Logged In'} />
        {:else if !enabled || !cli || account === null}
          <Subtitle text={!enabled ? 'Disabled' : !cli ? 'Install the CLI to check your account.' : 'Not logged in.'} />
        {/if}
      </span>
      {#if account?.logoutDisabled}
        <Subtitle text={account.logoutDisabled} wrap />
      {/if}
      {#if enabled && installation?.authError && (!stage || refreshing)}
        <MessageRow class="mt-2" role="alert" variant="danger" text={installation.authError} />
      {/if}
    {/snippet}
    {#snippet trailing()}
      {#if account}
        <Button icon={LogOut} text="Log Out" appearance="outline" aria-haspopup="dialog"
          disabled={busy || !!account.logoutDisabled} onclick={() => { confirmLogout = true }} />
      {:else}
        <Button icon={LogIn} text="Log In" appearance="outline" aria-haspopup="dialog"
          disabled={busy || account !== null} onclick={() => window.providers.run(provider.id, 'login')} />
      {/if}
    {/snippet}
  </Row>
  <Separator />
  <Row class="p-4" label="Available Models" testId={`llm-provider-${provider.id}-models`}
    labelNote={models ? `(${models.length})` : undefined}
    loadingText={refreshing?.models ? 'Refreshing…' : undefined}>
    {#snippet detailExtra()}
      {#if !enabled}
        <Subtitle text="Disabled" />
      {:else if !cli}
        <Subtitle text="Install the CLI to check available models." />
      {:else if account === null}
        <Subtitle text="Log in to check available models." />
      {:else if !account}
        <Subtitle text="Unable to check available models." />
      {:else if installation?.modelError}
        <MessageRow class="mt-2" role="alert" variant="danger" text={installation.modelError} />
      {:else if models?.length}
        <span class="mt-1 flex flex-wrap gap-2">
          {#each models as model (model.id)}
            <ValuePill text={model.name} title={model.id} />
          {/each}
        </span>
      {:else}
        <Subtitle text="No models available." />
      {/if}
    {/snippet}
  </Row>
</CardSurface>

{#if showAdvancedOptions}
  <LlmAdvancedOptionsDialog {provider} onclose={() => { showAdvancedOptions = false }} />
{/if}
{#if installation?.login}
  <LlmProviderLoginDialog {provider} login={installation.login} />
{/if}
{#if confirmLogout}
  <ConfirmationDialog
    bind:open={confirmLogout}
    icon={LogOut}
    title={`Log Out of ${provider.name}?`}
    description={`This may also log you out of other ${provider.cliName} installations that share this account.`}
    confirmText="Log Out"
    onconfirm={() => {
      confirmLogout = false
      void window.providers.run(provider.id, 'logout')
    }}
  />
{/if}

<style>
  /* Let long paths truncate without forcing the controls onto a second line. */
  :global(.providerCli > .cthulhuUiTitleSubtitleStack) {
    flex-basis: 220px;
  }

  /* Give the version and update notice room together before wrapping the controls. */
  :global(.providerCli:has(.cthulhuUiSeparatorDot) > .cthulhuUiTitleSubtitleStack) {
    flex-basis: 420px;
  }

  :global(.providerCli .cthulhuUiRowLabelLine) {
    flex-wrap: wrap;
    row-gap: 2px;
  }

  :global(.providerCli .cthulhuUiRowTrailing) {
    flex-wrap: wrap;
    margin-left: auto;
  }
</style>
