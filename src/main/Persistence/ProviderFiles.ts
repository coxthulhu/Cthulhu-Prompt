import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { app } from 'electron'
import { providerNames, type InstalledCli, type ProviderId, type ProviderState } from '@shared/runtime/Providers'
import { getBuildMode, isPlaywrightEnvironment } from '../appEnvironment'
import { ProviderError } from '../updates/ProviderErrors'
import { verifyProvider } from '../updates/ProviderLauncher'
import { codexTarget, isReleaseVersion, type ProviderRelease, type ProviderRequest } from '../updates/ProviderReleases'

/** Each CLI's executable relative to its version directory. */
const executables = { codex: 'bin/codex.exe', claude: 'claude.exe', antigravity: 'agy.exe' }

/** Playwright can simulate low space without filling the Windows system drive. */
export const systemDrive = {
  /** Count only the space available to the current Windows user. */
  async availableBytes(): Promise<number> {
    /** Available blocks and bytes per block on the system volume. */
    const { bavail, bsize } = await statfs(`${process.env.SystemDrive}\\`)
    return bavail * bsize
  }
}

/** Never share the user's managed downloads with development or isolated Electron tests. */
function directory(id: ProviderId): string {
  /** Installed and portable copies share the production directory. */
  const base = isPlaywrightEnvironment() ? app.getPath('userData')
    : join(process.env.LOCALAPPDATA!, getBuildMode() === 'development' ? 'Cthulhu Prompt Dev' : 'Cthulhu Prompt')
  return join(base, 'Providers', providerNames[id])
}

/** Windows may briefly hold a newly downloaded file open while scanning it. */
const remove = (path: string): Promise<void> => rm(path, { recursive: true, force: true, maxRetries: 3 })

/** Uninstall removes every version and the pointer under this provider alone. */
export const uninstallProvider = (id: ProviderId): Promise<void> => remove(directory(id))

/** Only a managed pointer with an executable on disk counts as installed. */
export async function readInstalledCli(id: ProviderId): Promise<InstalledCli | undefined> {
  try {
    /** Never accept an absolute path from the pointer. */
    const version = JSON.parse(await readFile(join(directory(id), 'active.json'), 'utf8'))?.version
    if (!isReleaseVersion(version)) return
    /** Derive the executable from the known package layout. */
    const path = join(directory(id), version, executables[id])
    /** A missing or empty file can be repaired by installing again. */
    const info = await stat(path)
    if (info.isFile() && info.size) return { version, path }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
  }
  return undefined
}

/** Remove interrupted downloads and retired versions after activation or on startup. */
export async function cleanProviderFiles(id: ProviderId, active?: string): Promise<void> {
  /** Restrict cleanup to known installation directories. */
  const root = directory(id)
  try {
    /** Refresh the pointer after an install attempt, even if another copy activated a version. */
    const files = await readdir(root)
    active ??= (await readInstalledCli(id))?.version
    for (const name of files) {
      if (name === '.install' || (active && name !== active && isReleaseVersion(name))) await remove(join(root, name))
    }
  } catch (error) {
    // Cleanup can retry at startup without undoing a successful activation.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Provider cleanup failed', error)
  }
}

/** Inspect the verified archive before extracting its complete Windows package. */
async function extractCodex(archive: string, destination: string, version: string): Promise<void> {
  /** System tar handles drive letters even if Git's tar is first on PATH. */
  const tar = (args: string[]) => promisify(execFile)(join(process.env.SystemRoot!, 'System32', 'tar.exe'), args, { windowsHide: true })
  /** Refuse absolute paths, parent traversal and links in the package. */
  const entries = (await tar(['-tzf', archive])).stdout.trim().split(/\r?\n/)
  /** Verbose tar listings identify regular files and directories by their first character. */
  const types = (await tar(['-tvzf', archive])).stdout.trim().split(/\r?\n/)
  if (entries.length !== types.length || types.some((line) => !/^[-d]/.test(line)) ||
    entries.some((name) => /[:\\]/.test(name) || name.replace(/\/$/, '').split('/').some((part) => !part || part === '..' || part === '.'))) {
    throw new ProviderError('The Codex package contains unsafe files. Installation was stopped.')
  }
  await tar(['-xzf', archive, '-C', destination])
  /** The package manifest identifies the release and its native entry point. */
  const manifest = JSON.parse(await readFile(join(destination, 'codex-package.json'), 'utf8'))
  if (manifest.version !== version || manifest.target !== codexTarget || manifest.entrypoint !== executables.codex) {
    throw new ProviderError('The Codex package does not match the requested release.')
  }
  for (const name of [executables.codex, 'bin/codex-code-mode-host.exe', 'codex-path/rg.exe']) {
    /** Missing helpers leave the CLI unable to perform agent work. */
    const file = await stat(join(destination, name))
    if (!file.isFile() || !file.size) throw new ProviderError('The Codex package is missing required files. Try again.')
  }
}

/** Windows can briefly retain an executable handle after the version check exits. */
async function moveVerifiedFiles(payload: string, destination: string): Promise<void> {
  // Allow up to one second for a temporary Windows lock to clear.
  for (let retries = 0; ; retries++) {
    try {
      return await rename(payload, destination)
    } catch (error) {
      /** Fail immediately for errors unrelated to a file lock. */
      const code = (error as NodeJS.ErrnoException).code
      if (retries === 10 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error
      await delay(100)
    }
  }
}

/** Stream and verify a new version before switching the active pointer on the same volume. */
export async function installProvider(
  id: ProviderId, release: ProviderRelease, request: ProviderRequest, cancel: AbortSignal,
  report: (progress: ProviderState) => void
): Promise<InstalledCli> {
  /** Name the affected CLI in installation errors. */
  const name = providerNames[id]
  /** Minimum free space for both initial installations and updates. */
  const minimumGB = 2
  /** Check before touching staging files or requesting a binary. */
  const available = await systemDrive.availableBytes().catch((cause) => {
    throw new ProviderError('Could not check free space on the Windows system drive. Try again.', { cause })
  })
  if (available < minimumGB * 1024 ** 3) {
    throw new ProviderError(`Installing ${name} requires at least ${minimumGB} GB of free space on the Windows system drive. Free up space and try again.`)
  }
  /** Only one operation at a time can own this provider's staging directory. */
  const root = directory(id)
  /** The staging directory also holds the temporary active pointer. */
  const staging = join(root, '.install')
  /** Only this subtree is published as the completed version. */
  const payload = join(staging, 'payload')
  /** Single-file releases stream directly to their final relative location. */
  const download = id === 'codex' ? join(staging, 'codex.tar.gz') : join(payload, executables[id])
  /** Limit stalled downloads while retaining explicit user cancellation. */
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(45 * 60 * 1000)])
  await remove(staging)
  try {
    await mkdir(payload, { recursive: true })
    report({ stage: 'Downloading', transferred: 0, total: release.size })
    /** The release URL comes exclusively from verified vendor metadata. */
    const response = await request(release.url, { signal })
    if (!response.ok) throw new ProviderError(`The ${name} download server returned HTTP ${response.status}. Try again later.`)
    if (!response.body) throw new ProviderError(`The ${name} download was empty. Try again.`)
    /** Google supplies the size in the HTTP response. */
    const total = release.size ?? Number(response.headers.get('content-length'))
    /** Hash while streaming so even large releases need no second pass. */
    const hash = createHash(release.algorithm)
    /** Count actual bytes received for both progress and integrity checks. */
    let transferred = 0
    /** Throttle renderer events during fast downloads. */
    let lastReport = 0
    /** Feed the file stream with backpressure and measure each chunk once. */
    async function* chunks() {
      for await (const chunk of response.body!) {
        transferred += chunk.byteLength
        if (total && transferred > total) throw new ProviderError(`The ${name} download was larger than expected. Try again.`)
        hash.update(chunk)
        if (Date.now() - lastReport >= 100 || transferred === total) {
          report({ stage: 'Downloading', transferred, total })
          lastReport = Date.now()
        }
        yield chunk
      }
    }
    await pipeline(chunks(), createWriteStream(download), { signal })
    cancel.throwIfAborted()
    if (!transferred || (total && transferred !== total)) {
      throw new ProviderError(`The ${name} download was incomplete. Try again.`)
    }
    if (hash.digest('hex') !== release.checksum) {
      throw new ProviderError(`The ${name} download failed its integrity check. Try again.`)
    }
    if (id === 'codex') {
      report({ stage: 'Extracting' })
      await extractCodex(download, payload, release.version)
    }
    report({ stage: 'Verifying' })
    await verifyProvider(id, join(payload, executables[id]), release.version, cancel)
    report({ stage: 'Installing' })
    /** A previous interruption may have left an unpublished version behind. */
    const destination = join(root, release.version)
    await remove(destination)
    await moveVerifiedFiles(payload, destination)
    /** Renaming the completed file keeps the old pointer intact until publication succeeds. */
    const pointer = join(staging, 'active.json')
    await writeFile(pointer, JSON.stringify({ version: release.version }))
    await rename(pointer, join(root, 'active.json'))
    return { version: release.version, path: join(destination, executables[id]) }
  } finally {
    await cleanProviderFiles(id)
  }
}
