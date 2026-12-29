import { createInterface } from 'node:readline'
import { stripVTControlCharacters } from 'node:util'
import { app } from 'electron'
import type { ProviderAccount, ProviderId, ProviderLogin } from '@shared/runtime/Providers'
import { launchProvider, runProvider } from './ProviderLauncher'

/** One pending interaction, owned by main until cancellation, completion or expiry. */
export type SignIn = {
  signal: AbortSignal
  show: (state: ProviderLogin) => void
  submit?: (response: string) => void
}

/** Explain why a CLI logout would leave the current authentication in effect. */
const externalLogin = 'This login is managed externally. Change the credential in Advanced Options or your CLI environment, then refresh.'

/** Display known subscription tiers from T3 Code's CodexProvider.ts and ClaudeProvider.ts. */
const plans = new Map(Object.entries({
  free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', prolite: 'Pro 100', promax: 'Pro 500',
  business: 'Business', self_serve_business_prolite: 'Business Premium', self_serve_business_usage_based: 'Business',
  team: 'Team', enterprise: 'Enterprise', ent26: 'Enterprise', enterprise_cbp_automation: 'Enterprise',
  enterprise_cbp_usage_based: 'Enterprise', edu: 'Edu', edu_plus: 'Edu', edu_pro: 'Edu',
  max: 'Max', max5: 'Max', max20: 'Ultra', maxplan: 'Max', max5x: 'Max', max20x: 'Ultra'
}))

/** Check CLI output before offering a link to Electron's external browser handler. */
function signInUrl(id: ProviderId, value: string): boolean {
  /** Restrict each provider to its own HTTPS authorization hosts. */
  const url = URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return false
  if (id === 'codex') return ['auth.openai.com', 'chatgpt.com', 'auth0.openai.com'].includes(url.hostname)
  if (id === 'claude') return /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/.test(url.hostname)
  /** Adapted from T3 Code's antigravityAuthSupport.ts, using Google's CLI code redirect. */
  const params = url.searchParams
  return url.hostname === 'accounts.google.com' && /^\/o\/oauth2\/(v2\/)?auth$/.test(url.pathname) &&
    ['state', 'redirect_uri', 'response_type'].every((key) => params.getAll(key).length === 1) &&
    !!params.get('state') && params.get('response_type') === 'code' &&
    params.get('redirect_uri') === 'https://antigravity.google/oauth-callback'
}

/** T3 Code's CodexCliAuth.ts uses one short-lived app-server per operation. Codex owns the callback. */
async function codex(path: string, action: 'read' | 'login' | 'logout', login?: SignIn): Promise<ProviderAccount | null> {
  /** Only account RPCs are needed. No thread or inference session is created. */
  const child = launchProvider('codex', path, ['app-server'], { timeout: login ? undefined : 30000 })
  child.stderr.resume()
  /** Write one JSON-RPC message per line. */
  const send = (method: string, id?: number, params?: object) => child.write(JSON.stringify({ method, id, params }))
  /** Match completion to the exact browser attempt, including an early notification. */
  let loginId: string | undefined
  /** Codex can deliver its notification before the start response. */
  let completed: { loginId: string; success: boolean } | undefined
  /** Ask Codex to release its localhost listener before stopping the child. */
  const cancel = () => {
    if (loginId) send('account/login/cancel', 3, { loginId })
    child.stop()
  }
  login?.signal.addEventListener('abort', cancel)
  try {
    /** Subscribe before starting the handshake so a fast response cannot be lost. */
    const messages = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    send('initialize', 1, { clientInfo: { name: 'cthulhu_prompt', title: 'Cthulhu Prompt', version: app.getVersion() } })
    for await (const line of messages) {
      /** Only the requested replies and the matching login notification affect this operation. */
      const { id, method, params, result, error } = JSON.parse(line)
      if (error) throw new Error('Codex account request failed')
      if (id === 1) {
        send('initialized')
        if (action === 'read') send('account/read', 2, { refreshToken: false })
        else if (action === 'login') send('account/login/start', 2, { type: 'chatgpt' })
        else send('account/logout', 2)
      } else if (id === 2) {
        if (action === 'logout') return null
        if (action === 'read') {
          /** An external model provider can be usable without a ChatGPT account. */
          const account = result.account
          if (account === null) return result.requiresOpenaiAuth ? null : { logoutDisabled: externalLogin }
          if (account.type === 'chatgpt') return { name: account.email ?? undefined, plan: plans.get(account.planType) }
          /** An API key saved by Codex itself can still be removed with account/logout. */
          const managed = account.type === 'apiKey'
            ? !child.hasVariable('CODEX_API_KEY') && !child.hasVariable('OPENAI_API_KEY')
            : account.credentialSource === 'codexManaged'
          return managed ? {} : { logoutDisabled: externalLogin }
        }
        if (result.type !== 'chatgpt' || !result.loginId || !signInUrl('codex', result.authUrl)) break
        loginId = result.loginId
        login!.show({ phase: 'waiting', url: result.authUrl })
      } else if (method === 'account/login/completed') completed = params
      if (loginId && completed?.loginId === loginId) {
        if (!completed.success) break
        return null
      }
    }
    throw new Error('Codex did not complete the account request')
  } finally {
    login?.signal.removeEventListener('abort', cancel)
    if (!login?.signal.aborted) child.stop()
    await child.exit
  }
}

/** Query the activated CLI with its effective options. A failed check must never invite a replacement login. */
export async function readProviderAccount(id: ProviderId, path: string): Promise<ProviderAccount | null> {
  if (id === 'codex') return codex(path, 'read')
  /** Both CLIs reserve exit 1 for signed out. Validate the response before accepting that result. */
  const { stdout, stderr, code, hasVariable } = await runProvider(id, path,
    id === 'claude' ? ['auth', 'status', '--json'] : ['login', '--status'], { timeout: 30000 })
  if (id === 'claude') {
    /** Claude reports authentication independently of whether the login includes an email. */
    const status = JSON.parse(stdout)
    if (code === 1 && status.loggedIn === false) return null
    if (code === 0 && status.loggedIn === true) {
      /** Console keys stored by Claude itself also support `auth logout`. */
      const external = ['oauth_token', 'api_key_helper', 'third_party'].includes(status.authMethod) ||
        ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'apiKeyHelper'].includes(status.apiKeySource) ||
        (status.authMethod === 'api_key' && status.apiKeySource !== '/login managed key')
      /** Some releases wrap the plan name in "Claude … Subscription". */
      const tier = status.subscriptionType?.toLowerCase().replace(/[ _-]/g, '').replace(/^claude|subscription$/g, '')
      return { name: status.email ?? undefined, plan: plans.get(tier), logoutDisabled: external ? externalLogin : undefined }
    }
  } else {
    /** Native agy login shares the terminal's profile, unlike T3's isolated ACP profile. */
    const output = stripVTControlCharacters(stdout + '\n' + stderr).trim()
    if (code === 1 && (!output || /not signed in|not logged in/i.test(output))) return null
    if (code === 0) {
      /** Google prints the identity and authentication method when available. */
      const name = /^Signed in as (.+?) (?:\([^)]+\))\.?$/im.exec(output)?.[1]
      /** ADC and Gemini API credentials outlive a local OAuth logout. */
      const external = hasVariable('AGY_ADC_AUTH', 'true') || /api key|application default credentials|vertex ai|\bADC\b/i.test(output)
      return { name, logoutDisabled: external ? externalLogin : undefined }
    }
  }
  throw new Error('Could not determine account status')
}

/** Adapted from T3 Code's antigravityLoginResponse. A pasted URL must belong to this sign-in. */
function validResponse(id: ProviderId, link: string, response: string): boolean {
  if (id === 'claude') return /^\S{1,4096}$/.test(response)
  if (/^[\w./~-]{1,2048}$/.test(response)) return true
  /** Only the original callback page can supply a full Google response. */
  const url = URL.parse(response)
  return !!url && !url.username && !url.password && !/\s/.test(response) &&
    url.origin + url.pathname === 'https://antigravity.google/oauth-callback' &&
    url.searchParams.getAll('state').length === 1 && url.searchParams.get('state') === new URL(link).searchParams.get('state') &&
    url.searchParams.getAll('code').length === 1 && !!url.searchParams.get('code')
}

/** Follow T3 Code's ClaudeAuth.ts and AntigravityDriver.ts paste-back flow with the shared Windows CLI profile. */
export async function loginProvider(id: ProviderId, path: string, login: SignIn): Promise<void> {
  if (id === 'codex') {
    await codex(path, 'login', login)
    return
  }
  /** Google explicitly supports paste-back without opening the browser. */
  let args = ['login', '--no-browser']
  if (id === 'claude') {
    login.show({ phase: 'method' })
    /** Pass only the three account switches supported by T3's Claude sign-in. */
    const method = await new Promise<string>((resolve) => {
      login.submit = (choice) => {
        if (['claudeai', 'console', 'sso'].includes(choice)) resolve(choice)
      }
      login.signal.addEventListener('abort', () => resolve(''), { once: true })
    })
    if (!method) return
    login.submit = undefined
    login.show({ phase: 'starting' })
    args = ['auth', 'login', '--' + method]
  }
  /** Keep stdin open for exactly one code. The CLI exchanges it and stores the resulting credentials. */
  const child = launchProvider(id, path, args, { suppressBrowser: id === 'claude' })
  login.signal.addEventListener('abort', child.stop, { once: true })
  /** Both streams may contain prompts, but only the first trusted URL is actionable. */
  let found = false
  /** Read whole lines so chunk boundaries cannot truncate an authorization URL. */
  const onLine = (line: string) => {
    if (found) return
    /** T3 strips terminal escapes and punctuation surrounding the URL. */
    const url = stripVTControlCharacters(line).match(/https:\/\/\S+/g)
      ?.map((token) => token.replace(/[.,;:!?)>\]"']+$/, '')).find((link) => signInUrl(id, link))
    if (!url) return
    found = true
    login.show({ phase: 'waiting', url })
    login.submit = (value) => {
      /** Never retain the pasted response in a provider snapshot or diagnostic. */
      const response = value.trim()
      if (!validResponse(id, url, response)) {
        login.show({ phase: 'waiting', url, error: 'Paste the code from this sign-in page and try again.' })
        return
      }
      login.submit = undefined
      login.show({ phase: 'verifying' })
      child.write(response)
    }
  }
  for (const input of [child.stdout, child.stderr]) createInterface({ input }).on('line', onLine)
  if (await child.exit !== 0) throw new Error('Sign-in failed')
}

/** Only the provider itself removes its saved credentials. */
export async function logoutProvider(id: ProviderId, path: string): Promise<void> {
  if (id === 'codex') {
    await codex(path, 'logout')
    return
  }
  /** The Google and Anthropic CLIs expose separate logout commands. */
  const { code } = await runProvider(id, path, id === 'claude' ? ['auth', 'logout'] : ['logout'], { timeout: 30000 })
  if (code !== 0) throw new Error('Logout failed')
}
