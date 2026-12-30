import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { unzipSync } from 'fflate'
import { hash, makeInstaller, refreshInstallerMeta, writeCatalog } from './artifacts.mjs'

function fakePeX64() {
  const buf = Buffer.alloc(128)
  buf.write('MZ', 0, 'ascii')
  buf.writeUInt32LE(64, 60)
  buf.writeUInt32LE(0x4550, 64)
  buf.writeUInt16LE(0x8664, 68)
  return buf
}

function fakeMachoArm64() {
  const buf = Buffer.alloc(128)
  buf.writeUInt32LE(0xfeedfacf, 0)
  buf.writeUInt32LE(0x0100000c, 4)
  return buf
}

test('refreshInstallerMeta recomputes size and sha256 after in-place signing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'monoswitch-artifacts-'))
  try {
    const extId = 'a'.repeat(32)
    const binary = join(root, 'monoswitch-setup.exe')
    await writeFile(binary, fakePeX64())
    const initial = await makeInstaller({ root, binary, os: 'windows', arch: 'x86_64', version: '0.1.0', extensionId: extId })
    assert.equal((await writeCatalog(root, '0.1.0', extId)).length, 1)

    // Simulate Authenticode signing appending signature bytes to the .exe
    const installerPath = join(root, 'extension', 'public', initial.file)
    const signedBytes = Buffer.concat([await readFile(installerPath), Buffer.from('SIMULATED-SIGNATURE')])
    await writeFile(installerPath, signedBytes)

    await assert.rejects(() => writeCatalog(root, '0.1.0', extId), /安装包校验失败/)

    const refreshed = await refreshInstallerMeta(root, { os: 'windows', arch: 'x86_64' })
    assert.equal(refreshed.length, 1)
    assert.equal(refreshed[0].size, signedBytes.length)
    assert.equal(refreshed[0].sha256, hash(signedBytes))

    const catalog = await writeCatalog(root, '0.1.0', extId)
    assert.equal(catalog.length, 1)
    assert.equal(catalog[0].sha256, hash(signedBytes))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('macOS installer keeps Install MonoSwitch.app at ZIP root and rejects illegal meta file paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'monoswitch-artifacts-mac-'))
  try {
    const extId = 'b'.repeat(32)
    const binary = join(root, 'monoswitch-setup')
    await writeFile(binary, fakeMachoArm64())
    const item = await makeInstaller({ root, binary, os: 'macos', arch: 'aarch64', version: '0.1.0', extensionId: extId })
    const entries = Object.keys(unzipSync(await readFile(join(root, 'extension', 'public', item.file))))
    assert.ok(entries.includes('Install MonoSwitch.app/Contents/Info.plist'))
    assert.ok(entries.includes('Install MonoSwitch.app/Contents/MacOS/monoswitch-setup'))

    const metaPath = join(root, 'extension', 'public', 'installers', 'macos-aarch64.meta.json')
    await writeFile(metaPath, JSON.stringify({ ...item, file: '../escape.zip' }))
    await assert.rejects(() => refreshInstallerMeta(root, { os: 'macos', arch: 'aarch64' }), /安装包路径不合法/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
