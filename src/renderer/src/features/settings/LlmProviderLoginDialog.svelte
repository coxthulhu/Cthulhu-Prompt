<script lang="ts">
  import { Building2, ExternalLink, LogIn, SquareTerminal, UserRound } from '@lucide/svelte'
  import type { ProviderLogin } from '@shared/runtime/Providers'
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import LabeledField from '@renderer/common/cthulhu-ui/forms/LabeledField.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'
  import SimpleSelectorButton from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'
  import type { LlmProvider } from './llmProviders'

  /** Main owns the active CLI and its link. Only this dialog holds the draft response. */
  let { provider, login }: { provider: LlmProvider; login: ProviderLogin } = $props()
  /** Match T3 Code's Claude account methods and subscription default. */
  const methods = [
    { id: 'claudeai', label: 'Claude Subscription', icon: UserRound },
    { id: 'console', label: 'Anthropic Console', icon: SquareTerminal },
    { id: 'sso', label: 'Single Sign-On', icon: Building2 }
  ]
  /** Select the account type before asking Claude for its sign-in URL. */
  let method = $state(methods[0])
  /** A code is never saved with the user's preferences. */
  let code = $state('')
  /** Codex completes through its local browser callback. */
  const paste = $derived(login.phase === 'waiting' && provider.id !== 'codex')
  /** Only the first step of Claude sign-in requires an account type. */
  const choosing = $derived(login.phase === 'method')

  /** Send the selected method or one-time response to the waiting process. */
  function submit(): void {
    void window.providers.run(provider.id, 'submit', choosing ? method.id : code)
    code = ''
  }
</script>

<!-- Both browser and paste-back sign-ins require an explicit click to open or copy the link. -->
<Dialog
  open
  class="w-full max-w-[520px]"
  icon={LogIn}
  title={`Log In to ${provider.name}`}
  subtitle={choosing ? 'Choose how to sign in to Claude Code.' : 'Complete sign-in in your browser.'}
  showSubmitButton={choosing || paste}
  submitText={choosing ? 'Continue' : 'Submit Code'}
  submitDisabled={paste && !code.trim()}
  submitError={login.error}
  onsubmit={submit}
  oncancel={() => window.providers.run(provider.id, 'cancel')}
>
  <div class="grid gap-4 px-1 py-4" aria-live="polite">
    {#if choosing}
      <SimpleSelectorButton label="Login method" items={methods} selectedItem={method} size="large"
        onselect={(item) => { method = methods.find((entry) => entry.id === item.id)! }} />
    {:else if login.url}
      <div class="flex items-center gap-2">
        <LinkButton text="Open Sign-In Page" icon={ExternalLink} variant="accent"
          href={login.url} target="_blank" rel="noreferrer" />
        <CopyButton text={login.url} label="Copy Sign-In Link" />
      </div>
      {#if paste}
        <LabeledField title="Sign-In Code"
          help={provider.id === 'claude' ? 'Paste the code shown by Claude.' : 'Paste the code or the final Antigravity page URL.'}>
          <TextInput class="w-full" aria-label="Sign-In Code" bind:value={code} autocomplete="off"
            spellcheck="false" maxlength={16384} placeholder="Paste code here"
            onkeydown={(event) => { if (event.key === 'Enter' && !event.isComposing && code.trim()) submit() }} />
        </LabeledField>
      {:else}
        <StatusIndicator icon={Spinner} size="large" text="Waiting for sign-in on this computer…" />
      {/if}
    {:else}
      <StatusIndicator icon={Spinner} size="large"
        text={login.phase === 'starting' ? 'Preparing sign-in…' : 'Verifying sign-in…'} />
    {/if}
  </div>
</Dialog>
