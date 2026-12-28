import { valid } from 'semver'
import { providerNames, type ProviderId } from '@shared/runtime/Providers'
import { ProviderError } from './ProviderErrors'

/** Playwright supplies offline metadata and byte streams at this boundary. */
export type ProviderRequest = (url: string, options: { signal: AbortSignal }) => Promise<Response>

/** A vendor's checksum and URL always refer to the same Windows release. */
export type ProviderRelease = {
  version: string
  url: string
  algorithm: 'sha256' | 'sha512'
  checksum: string
  size?: number
}

/** Windows package target shared by release selection and Codex manifest validation. */
export const codexTarget = process.arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc'

/** Only normal release numbers can become directory names or URL components. */
export const isReleaseVersion = (version: unknown): version is string =>
  typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) && !!valid(version)

/** Resolve the latest public Windows build independently of the application's release channel. */
export async function latestProviderRelease(id: ProviderId, request: ProviderRequest): Promise<ProviderRelease> {
  /** Only request releases for Windows targets the installer understands. */
  const provider = providerNames[id]
  if (process.arch !== 'x64' && process.arch !== 'arm64') {
    throw new ProviderError(`${provider} is unavailable for this Windows architecture.`)
  }
  /** Bound metadata lookups separately from the much larger binary transfers. */
  const signal = AbortSignal.timeout(30000)
  /** Read the complete response before parsing so network errors stay distinct from bad metadata. */
  const get = async (url: string): Promise<string> => {
    try {
      /** Vendor release information for the selected Windows architecture. */
      const response = await request(url, { signal })
      if (!response.ok) throw new ProviderError(`The ${provider} release server returned HTTP ${response.status}. Try again later.`)
      return await response.text()
    } catch (cause) {
      if (cause instanceof ProviderError) throw cause
      throw new ProviderError(signal.aborted
        ? `The ${provider} release check timed out. Try again.`
        : `Could not check for the latest ${provider} release. Check your internet connection and try again.`, { cause })
    }
  }
  if (id === 'codex') {
    /** GitHub's latest release excludes prereleases and includes each asset's SHA-256 digest. */
    const release = JSON.parse(await get('https://api.github.com/repos/openai/codex/releases/latest')) as {
      tag_name: string
      assets: { name: string; digest: string; size: number }[]
    }
    /** The full package includes Codex's Windows helpers and search tool. */
    const name = `codex-package-${codexTarget}.tar.gz`
    /** Match only the CLI package for this architecture. */
    const asset = release.assets.find((entry) => entry.name === name)
    /** The Rust CLI tag includes a prefix absent from its package manifest. */
    const version = /^rust-v(.+)$/.exec(release.tag_name)?.[1]
    if (isReleaseVersion(version) && asset && /^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
      return {
        version, size: asset.size, algorithm: 'sha256', checksum: asset.digest.slice(7),
        url: `https://github.com/openai/codex/releases/download/rust-v${version}/${name}`
      }
    }
  } else if (id === 'claude') {
    /** Anthropic's native installer uses the same release feed before setting up a global launcher. */
    const base = 'https://downloads.claude.ai/claude-code-releases'
    /** The latest channel publishes normal releases immediately. */
    const version = (await get(`${base}/latest`)).trim()
    if (isReleaseVersion(version)) {
      /** The platform checksum covers the standalone executable. */
      const manifest = JSON.parse(await get(`${base}/${version}/manifest.json`)) as {
        version: string
        platforms: Record<string, { checksum: string; size: number }>
      }
      /** Claude uses Node's architecture names for native Windows builds. */
      const platform = `win32-${process.arch}`
      /** Select the checksum and size together. */
      const asset = manifest.platforms[platform]
      if (manifest.version === version && asset && /^[a-f0-9]{64}$/.test(asset.checksum)) {
        return { version, algorithm: 'sha256', checksum: asset.checksum, size: asset.size, url: `${base}/${version}/${platform}/claude.exe` }
      }
    }
  } else {
    /** Google's updater names x64 differently in the manifest and binary URLs. */
    const target = process.arch === 'arm64' ? 'windows_arm64' : 'windows_amd64'
    /** Google's Windows release is a single executable with a SHA-512 digest. */
    const { version, url, sha512 } = JSON.parse(await get(
      `https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/${target}.json`
    )) as { version: string; url: string; sha512: string }
    /** Accept only Google's matching version, build number and Windows file. */
    const prefix = `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-`
    /** The ARM folder is abbreviated while the file name uses arm64. */
    const file = process.arch === 'arm64' ? 'windows-arm/cli_windows_arm64.exe' : 'windows-x64/cli_windows_x64.exe'
    if (isReleaseVersion(version) && /^[a-f0-9]{128}$/i.test(sha512) && url.startsWith(prefix) &&
      /^\d+\//.test(url.slice(prefix.length)) && url.slice(prefix.length).replace(/^\d+\//, '') === file) {
      return { version, url, algorithm: 'sha512', checksum: sha512.toLowerCase() }
    }
  }
  throw new ProviderError(`Could not verify the latest ${provider} release. Try again later.`)
}
