import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { app } from 'electron'
import { providerNames, type InstalledCli, type ProviderId, type ProviderState } from '@shared/runtime/Providers'
import { getBuildMode, isPlaywrightEnvironment } from '../appEnvironment'
import { codexTarget, isReleaseVersion, type ProviderRelease, type ProviderRequest } from '../updates/ProviderReleases'

/** Each CLI's executable relative to its version directory. */
const executables = { codex: 'bin/codex.exe', claude: 'claude.exe', antigravity: 'agy.exe' }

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
    for (const name of await readdir(root)) {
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
    throw new Error('The Codex package contains an invalid entry.')
  }
  await tar(['-xzf', archive, '-C', destination])
  /** The package manifest identifies the release and its native entry point. */
  const manifest = JSON.parse(await readFile(join(destination, 'codex-package.json'), 'utf8'))
  if (manifest.version !== version || manifest.target !== codexTarget || manifest.entrypoint !== executables.codex) {
    throw new Error('The Codex package does not match the requested release.')
  }
  for (const name of [executables.codex, 'bin/codex-code-mode-host.exe', 'codex-path/rg.exe']) {
    /** Missing helpers leave the CLI unable to perform agent work. */
    const file = await stat(join(destination, name))
    if (!file.isFile() || !file.size) throw new Error('The Codex package is incomplete.')
  }
}

/** Stream and verify a new version before switching the active pointer on the same volume. */
export async function installProvider(
  id: ProviderId, release: ProviderRelease, request: ProviderRequest, cancel: AbortSignal,
  report: (progress: ProviderState) => void
): Promise<InstalledCli> {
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
  await mkdir(payload, { recursive: true })
  try {
    report({ stage: 'Downloading', transferred: 0, total: release.size })
    /** The release URL comes exclusively from verified vendor metadata. */
    const response = await request(release.url, { signal })
    if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status}).`)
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
    report({ stage: 'Verifying' })
    if (!transferred || (total && transferred !== total) || hash.digest('hex') !== release.checksum) {
      throw new Error('The download failed its integrity check. Try again.')
    }
    if (id === 'codex') {
      report({ stage: 'Extracting' })
      await extractCodex(download, payload, release.version)
    }
    report({ stage: 'Installing' })
    /** A previous interruption may have left an unpublished version behind. */
    const destination = join(root, release.version)
    await remove(destination)
    await rename(payload, destination)
    /** Renaming the completed file keeps the old pointer intact until publication succeeds. */
    const pointer = join(staging, 'active.json')
    await writeFile(pointer, JSON.stringify({ version: release.version }))
    await rename(pointer, join(root, 'active.json'))
    return { version: release.version, path: join(destination, executables[id]) }
  } finally {
    await cleanProviderFiles(id, (await readInstalledCli(id))?.version)
  }
}
