// bin/protophor, the plugin's launcher, with a release's lib/ whose
// executable is a gzipped shell script that prints its version, its path
// and its arguments. test/dist.test.js runs it with the real executable.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const BIN = fileURLToPath(new URL('../bin/protophor', import.meta.url))
const OS = { linux: 'linux', darwin: 'darwin' }[process.platform]
const ARCH = { x64: 'x64', arm64: 'arm64' }[process.arch]
const NAME = `protophor-${OS}-${ARCH}`
const skip = (!OS || !ARCH) && `bin/protophor names no executable for ${process.platform}-${process.arch}`

const cksum = (text) => execFileSync('sh', ['-c', 'printf %s "$1" | cksum | cut -d " " -f 1', 'sh', text], { encoding: 'utf8' }).trim()

// plugin is a plugin folder in a temporary folder, with bin/protophor and
// lib/: the executable gzipped, as version, and a book build.
function plugin (t) {
  const tmp = mkdtempSync(join(tmpdir(), 'protophor-bin-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const dir = join(tmp, 'plugin')
  mkdirSync(join(dir, 'bin'), { recursive: true })
  mkdirSync(join(dir, 'lib', 'bookbuild'), { recursive: true })
  copyFileSync(BIN, join(dir, 'bin', 'protophor'))
  release(dir, 'v1')
  const cache = join(tmp, 'cache')
  return { tmp, dir, cache, base: join(cache, 'protophor'), env: { ...process.env, XDG_CACHE_HOME: cache } }
}

// release writes the executable of version into dir's lib/, gzipped.
function release (dir, version, time = Date.now() / 1000) {
  const gz = join(dir, 'lib', `${NAME}.gz`)
  writeFileSync(gz, gzipSync(`#!/bin/sh\necho "${version} $0 $*"\n`))
  utimesSync(gz, time, time)
}

const run = (bin, args, env) => spawnSync(bin, args, { env, encoding: 'utf8' })

test('the first run unpacks the executable into the cache, beside links to lib/, and runs it', { skip }, (t) => {
  const { dir, base, env } = plugin(t)
  const r = run(join(dir, 'bin', 'protophor'), ['site', '--', 'x'], env)
  assert.equal(r.status, 0, r.stderr)
  const [key, ...more] = readdirSync(base)
  assert.deepEqual(more, [])
  assert.match(key, new RegExp(`^${cksum(join(dir, 'lib'))}-\\d+$`))
  assert.equal(r.stdout, `v1 ${join(base, key, NAME)} site -- x\n`)
  assert.deepEqual(readdirSync(join(base, key)).sort(), ['bookbuild', NAME])
  assert.equal(readlinkSync(join(base, key, 'bookbuild')), join(dir, 'lib', 'bookbuild'))
})

test('it runs through a link to it, and with CDPATH set', { skip }, (t) => {
  const { tmp, dir, env } = plugin(t)
  mkdirSync(join(tmp, 'path'))
  symlinkSync(join(dir, 'bin', 'protophor'), join(tmp, 'path', 'protophor'))
  symlinkSync(join('..', 'path', 'protophor'), join(tmp, 'plugin', 'again'))
  for (const bin of [join(tmp, 'path', 'protophor'), join(tmp, 'plugin', 'again')]) {
    const r = run(bin, ['--version'], { ...env, CDPATH: `.:${tmp}` })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /^v1 .* --version\n$/)
  }
})

test('a lib/ changed in place is unpacked again, and the old folders are removed', { skip }, (t) => {
  const { tmp, dir, base, env } = plugin(t)
  assert.equal(run(join(dir, 'bin', 'protophor'), [], env).status, 0)
  // The launcher before keyed by lib/'s path alone, and left half-unpacked
  // folders; another plugin's lib/ is gone; a third's is there.
  const lib = cksum(join(dir, 'lib'))
  mkdirSync(join(base, lib))
  mkdirSync(join(base, `${lib}.Ab12Cd`))
  mkdirSync(join(base, '1-2'))
  symlinkSync(join(tmp, 'gone', 'bookbuild'), join(base, '1-2', 'bookbuild'))
  mkdirSync(join(base, '3-4'))
  symlinkSync(join(dir, 'lib', 'bookbuild'), join(base, '3-4', 'bookbuild'))
  release(dir, 'v2', Date.now() / 1000 + 10)
  mkdirSync(join(dir, 'lib', 'books'))
  const r = run(join(dir, 'bin', 'protophor'), [], env)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^v2 /)
  const keys = readdirSync(base)
  assert.deepEqual(keys.filter((k) => k !== '3-4').length, 1, keys.join(' '))
  assert.ok(keys.includes('3-4'))
  const key = keys.find((k) => k.startsWith(`${lib}-`))
  assert.deepEqual(readdirSync(join(base, key)).sort(), ['bookbuild', 'books', NAME])
})

test('first runs at once each run the executable, and unpack it into one folder', { skip }, async (t) => {
  const { dir, base, env } = plugin(t)
  const runs = Array.from({ length: 6 }, () => {
    const child = spawn(join(dir, 'bin', 'protophor'), ['go'], { env })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    return once(child, 'close').then(([code]) => ({ code, out }))
  })
  for (const r of await Promise.all(runs)) {
    assert.equal(r.code, 0)
    assert.match(r.out, /^v1 .* go\n$/)
  }
  const [key, ...more] = readdirSync(base)
  assert.deepEqual(more, [])
  assert.deepEqual(readdirSync(join(base, key)).sort(), ['bookbuild', NAME])
})

test('a signal while it unpacks leaves no half executable', { skip, timeout: 30_000 }, async (t) => {
  const { tmp, dir, base, env } = plugin(t)
  // A gzip that writes half of it, then hangs.
  mkdirSync(join(tmp, 'slow'))
  writeFileSync(join(tmp, 'slow', 'gzip'), '#!/bin/sh\necho half\nexec sleep 30\n')
  chmodSync(join(tmp, 'slow', 'gzip'), 0o755)
  const child = spawn(join(dir, 'bin', 'protophor'), [], { env: { ...env, PATH: `${join(tmp, 'slow')}:${env.PATH}` }, detached: true })
  // Half of it written, not just the file there: a signal that lands
  // before gzip runs is caught in the shell's child before its exec, and
  // lost, so it waits out the sleep.
  const half = () => existsSync(base) && readdirSync(base).some((k) => readdirSync(join(base, k)).some((f) => f.startsWith(`${NAME}.`) && statSync(join(base, k, f)).size > 0))
  for (const end = Date.now() + 10_000; !half();) {
    assert.ok(Date.now() < end, 'no half executable in the cache')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  process.kill(-child.pid, 'SIGTERM')
  const [code] = await once(child, 'exit')
  assert.equal(code, 143)
  const [key] = readdirSync(base)
  assert.deepEqual(readdirSync(join(base, key)), ['bookbuild'])
})

test('a signal to it alone while mktemp runs leaves no file behind', { skip, timeout: 30_000 }, async (t) => {
  const { tmp, dir, base, env } = plugin(t)
  // A mktemp that makes the file, then takes a while: the launcher has
  // its traps set before it, so it removes the file once mktemp is done.
  const mktemp = execFileSync('sh', ['-c', 'command -v mktemp'], { encoding: 'utf8' }).trim()
  mkdirSync(join(tmp, 'slow'))
  writeFileSync(join(tmp, 'slow', 'mktemp'), `#!/bin/sh\n${mktemp} "$@" && sleep 2\n`)
  chmodSync(join(tmp, 'slow', 'mktemp'), 0o755)
  const child = spawn(join(dir, 'bin', 'protophor'), [], { env: { ...env, PATH: `${join(tmp, 'slow')}:${env.PATH}` } })
  const made = () => existsSync(base) && readdirSync(base).some((k) => readdirSync(join(base, k)).some((f) => f.startsWith(`${NAME}.`)))
  for (const end = Date.now() + 10_000; !made();) {
    assert.ok(Date.now() < end, 'no file from mktemp in the cache')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  child.kill('SIGTERM')
  const [code] = await once(child, 'exit')
  assert.equal(code, 143)
  const [key] = readdirSync(base)
  assert.deepEqual(readdirSync(join(base, key)), ['bookbuild'])
})

test('with no folder to unpack into, it says so and exits 2', { skip }, (t) => {
  const { tmp, dir, env } = plugin(t)
  const { HOME, XDG_CACHE_HOME, ...none } = env
  const homeless = run(join(dir, 'bin', 'protophor'), [], none)
  assert.equal(homeless.status, 2)
  assert.equal(homeless.stderr, `protophor: no folder to unpack ${NAME}.gz into: set HOME or XDG_CACHE_HOME\n`)
  writeFileSync(join(tmp, 'file'), '')
  const unwritable = run(join(dir, 'bin', 'protophor'), [], { ...env, XDG_CACHE_HOME: join(tmp, 'file') })
  assert.equal(unwritable.status, 2)
  assert.match(unwritable.stderr, /^protophor: can't write .*\/file\/protophor\/\d+-\d+\n$/)
})
