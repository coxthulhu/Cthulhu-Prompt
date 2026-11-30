import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

for (const name of [
  'AZURE_SIGNING_ENDPOINT',
  'AZURE_SIGNING_ACCOUNT',
  'AZURE_SIGNING_PROFILE',
  'AZURE_SIGNING_PUBLISHER'
]) {
  if (!process.env[name]?.trim()) throw new Error(`Missing signing variable ${name}`)
}

const signingScript = fileURLToPath(new URL('./sign-windows.ps1', import.meta.url))

export default {
  extends: './electron-builder.yml',
  win: {
    forceCodeSigning: true,
    verifyUpdateCodeSignature: true,
    signtoolOptions: {
      publisherName: process.env.AZURE_SIGNING_PUBLISHER,
      signingHashAlgorithms: ['sha256'],
      sign({ path }) {
        execFileSync('pwsh.exe', [
          '-NoProfile', '-NonInteractive', '-File', signingScript, '-Path', path, '-Sign'
        ], { stdio: 'inherit' })
      }
    }
  }
}
