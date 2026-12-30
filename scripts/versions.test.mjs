import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extensionId } from './host-config.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SEMVER_RE = /^\d+\.\d+\.\d+$/

function parseSemver(version) {
  assert.match(version, SEMVER_RE, `Expected X.Y.Z semver, got: ${version}`)
  return version.split('.').map(Number)
}

function compareSemver(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

function cargoVersion(tomlText, file) {
  const match = tomlText.match(/^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)
  assert.ok(match, `Could not find [package] version in ${file}`)
  return match[1]
}

test('core manifests, protocol, and Rust crates share a single version', async () => {
  const rootPkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const extPkg = JSON.parse(await readFile(join(root, 'extension', 'package.json'), 'utf8'))
  const manifest = JSON.parse(await readFile(join(root, 'extension', 'public', 'manifest.json'), 'utf8'))
  const protocol = await readFile(join(root, 'shared', 'protocol.ts'), 'utf8')
  const protocolMatch = protocol.match(/export const VERSION = '([^']+)'/)
  assert.ok(protocolMatch, 'Could not find VERSION in shared/protocol.ts')
  const nativeToml = await readFile(join(root, 'native', 'Cargo.toml'), 'utf8')
  const setupToml = await readFile(join(root, 'setup', 'Cargo.toml'), 'utf8')

  const expected = rootPkg.version
  parseSemver(expected)
  assert.equal(extPkg.version, expected, 'extension/package.json version drift')
  assert.equal(manifest.version, expected, 'extension/public/manifest.json version drift')
  assert.equal(protocolMatch[1], expected, 'shared/protocol.ts VERSION drift')
  assert.equal(cargoVersion(nativeToml, 'native/Cargo.toml'), expected, 'native/Cargo.toml version drift')
  assert.equal(cargoVersion(setupToml, 'setup/Cargo.toml'), expected, 'setup/Cargo.toml version drift')

  const webstore = JSON.parse(await readFile(join(root, 'scripts', 'webstore.json'), 'utf8'))
  assert.equal(extensionId(webstore.key), webstore.id, 'scripts/webstore.json key/id mismatch')
  assert.ok(
    compareSemver(webstore.version, expected) >= 0,
    `scripts/webstore.json version (${webstore.version}) must be >= core version (${expected})`,
  )
})

test('minimum Chrome version in docs matches manifest.json', async () => {
  const manifest = JSON.parse(await readFile(join(root, 'extension', 'public', 'manifest.json'), 'utf8'))
  const minChrome = manifest.minimum_chrome_version
  assert.match(minChrome, /^\d+$/)
  for (const rel of ['README.md', 'docs/architecture.md', 'docs/troubleshooting.md']) {
    const text = await readFile(join(root, rel), 'utf8')
    assert.ok(
      text.includes(`Chrome / Chromium ${minChrome}`),
      `${rel} must document Chrome / Chromium ${minChrome}`,
    )
  }
})
