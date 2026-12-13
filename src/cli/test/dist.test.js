// The protophor executable as sea/build.js builds it into dist/: bin/protophor,
// its subcommands, its .js dispatch, and the spec board's server it starts,
// with only lib/ beside it. Skipped when there is no dist/.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { FILES, fixture, git } from '../../specboard/test/fixture.js'
import { HELP, protophor } from './helpers.js'

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const BIN = join(DIST, 'bin', 'protophor')
const EXE = join(DIST, 'lib', `protophor-${process.platform}-${process.arch}`)
const skip = !existsSync(EXE) && 'no dist/: run node sea/build.js in src/cli/'
const INDEX = 'metafore/books/architecture/INDEX.md'
// The headless Chrome diagrams.js runs mmdc with.
const browser = process.env.JAM_BROWSER || ['/opt/chrome-headless-shell/chrome-headless-shell'].find(existsSync)

const BOOKS = join(DIST, 'lib', 'books', 'node_modules')
const version = (pkg) => JSON.parse(readFileSync(join(BOOKS, pkg, 'package.json'), 'utf8')).version
const own = (dir) => JSON.parse(readFileSync(new URL(`../../${dir}/package.json`, import.meta.url), 'utf8')).version

const run = (args, cwd) => protophor(args, { bin: [BIN], cwd })

test('--version prints the plugin\'s version, the spec board\'s, unified\'s, mermaid-cli\'s and its Node\'s', { skip }, () => {
  assert.match(execFileSync(BIN, ['--version'], { encoding: 'utf8' }), new RegExp(`^protophor ${own('cli')}\\nspecboard ${own('specboard')}\\nunified ${version('unified')}\\n@mermaid-js/mermaid-cli ${version('@mermaid-js/mermaid-cli')}\\nnode 22\\.\\d+\\.\\d+\\n$`))
})

test('dist/ is bin/ and lib/: the executable, the packages and the book build', { skip }, () => {
  assert.deepEqual(readdirSync(DIST).sort(), ['bin', 'lib'])
  assert.deepEqual(readdirSync(join(DIST, 'bin')), ['protophor'])
  assert.deepEqual(readdirSync(join(DIST, 'lib')).sort(), ['bookbuild', 'books', `protophor-${process.platform}-${process.arch}`, 'specboard'])
  // src/'s packages, at the versions its lockfile pins.
  const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8')).packages
  for (const pkg of ['unified', 'remark-parse', 'rehype-stringify', 'pagefind', 'yaml', '@mermaid-js/mermaid-cli', 'puppeteer']) {
    assert.equal(version(pkg), lock[`node_modules/${pkg}`].version, pkg)
  }
})

test('lib/bookbuild/ is the book build, without its tests, and finds its packages in lib/books/', { skip }, () => {
  const lib = join(DIST, 'lib', 'bookbuild')
  for (const f of ['index.js', 'site.js', 'render.js', 'catalog.js', 'cli.js', 'options.js', 'requests/cli.js', 'package.json', 'ui/book.css']) assert.ok(existsSync(join(lib, f)), f)
  assert.ok(!existsSync(join(lib, 'test')))
  assert.equal(readlinkSync(join(lib, 'node_modules')), join('..', 'books', 'node_modules'))
  assert.equal(realpathSync(join(lib, 'node_modules', 'unified')), realpathSync(join(BOOKS, 'unified')))
})

test('a gzipped executable, as a release holds it, is unpacked once into the cache and runs with lib/', { skip, timeout: 120_000 }, (t) => {
  const { tmp } = fixture(t)
  // The plugin as a release holds it: lib/ with the executable gzipped.
  const plugin = join(tmp, 'plugin')
  mkdirSync(join(plugin, 'bin'), { recursive: true })
  mkdirSync(join(plugin, 'lib'))
  copyFileSync(BIN, join(plugin, 'bin', 'protophor'))
  for (const f of ['bookbuild', 'books', 'specboard']) symlinkSync(join(DIST, 'lib', f), join(plugin, 'lib', f))
  writeFileSync(join(plugin, 'lib', `${basename(EXE)}.gz`), gzipSync(readFileSync(EXE), { level: 1 }))
  const env = { ...process.env, XDG_CACHE_HOME: join(tmp, 'cache') }
  const version = () => execFileSync(join(plugin, 'bin', 'protophor'), ['--version'], { env, encoding: 'utf8' })
  assert.equal(version(), execFileSync(BIN, ['--version'], { encoding: 'utf8' }))
  const [key, ...more] = readdirSync(join(tmp, 'cache', 'protophor'))
  assert.deepEqual(more, [])
  const cache = join(tmp, 'cache', 'protophor', key)
  assert.deepEqual(readdirSync(cache).sort(), ['bookbuild', 'books', basename(EXE), 'specboard'])
  assert.equal(realpathSync(join(cache, 'books')), realpathSync(join(DIST, 'lib', 'books')))
  // The second run takes the unpacked one.
  const { mtimeMs } = statSync(join(cache, basename(EXE)))
  assert.match(version(), /^protophor /)
  assert.equal(statSync(join(cache, basename(EXE))).mtimeMs, mtimeMs)
})

test('build, site and request run the book build from lib/bookbuild/',{ skip, timeout: 180_000 }, (t) => {
  const { root, seed } = fixture(t, { files: HELP })
  const build = run(['build'], root)
  assert.equal(build.code, 0, build.err + build.out)
  assert.match(build.out, /wrote the team site of metafore\/books\/help \(next\)/)
  git(seed, 'push', '--quiet', 'origin', 'main:release')
  git(root, 'fetch', '--quiet', 'origin')
  const site = run(['site'], root)
  assert.equal(site.code, 0, site.err + site.out)
  assert.match(site.out, /\(released, next, goal\)/)
  assert.ok(existsSync(join(root, '.protophor', 'site', 'pagefind')))
  const check = run(['request', 'check'], root)
  assert.equal(check.code, 0, check.err + check.out)
  assert.match(check.out, /^request check: /m)
})

test('board build is the spec board\'s', { skip, timeout: 120_000 }, (t) => {
  const { root, tmp } = fixture(t, { files: HELP })
  const clean = run(['board', 'build', '--root', root, '--json'], tmp)
  assert.equal(clean.code, 0, clean.err + clean.out)
  // A broken link is an error at its file and line.
  mkdirSync(join(root, 'metafore/books/architecture'), { recursive: true })
  writeFileSync(join(root, 'metafore/books/architecture/book.yml'), FILES['metafore/books/architecture/book.yml'])
  writeFileSync(join(root, INDEX), '---\nsummary: The map.\n---\n# Index\n\nOne, and [gone](gone.md).\n')
  const broken = run(['board', 'build', '--root', root, '--json'], tmp)
  assert.equal(broken.code, 1, broken.err)
  assert.ok(broken.out.includes(`{"level":"error","file":"${INDEX}","line":6,"message":"link to a page that isn't there: gone.md"}`), broken.out)
})

test('a .js file runs as under node: process.argv is the executable, the file and its arguments', { skip }, (t) => {
  const { tmp } = fixture(t)
  const file = join(tmp, 'argv.js')
  writeFileSync(file, 'console.log(JSON.stringify(process.argv))\n')
  assert.deepEqual(JSON.parse(execFileSync(BIN, [file, 'a', '--b'], { encoding: 'utf8' })), [EXE, file, 'a', '--b'])
  // As diagrams.js runs mmdc.
  const mmdc = join(BOOKS, '@mermaid-js', 'mermaid-cli', 'src', 'cli.js')
  assert.equal(execFileSync(BIN, [mmdc, '--version'], { encoding: 'utf8' }).trim(), version('@mermaid-js/mermaid-cli'))
})

test('a .js file that throws exits 1, as under node', { skip }, (t) => {
  const { tmp } = fixture(t)
  const file = join(tmp, 'throws.js')
  writeFileSync(file, 'throw new Error("boom")\n')
  const r = spawnSync(BIN, [file], { encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Error: boom/)
})

test('it runs with the proxy from the environment and the system\'s CAs, as `just specboard` did', { skip }, async (t) => {
  const { tmp } = fixture(t)
  // The fetch tunnels through the proxy; this one only notes where to.
  let seen = null
  const proxy = createServer()
  proxy.on('connect', (req, socket) => {
    seen = req.url
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => proxy.close())
  const file = join(tmp, 'fetch.js')
  writeFileSync(file, 'console.log(process.env.NODE_OPTIONS)\nawait fetch("http://specboard.invalid/x").catch(() => {})\n')
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?_proxy|no_proxy|node_use_env_proxy|node_options)$/i.test(k)))
  env.HTTP_PROXY = `http://127.0.0.1:${proxy.address().port}`
  const out = await new Promise((resolve, reject) => execFile(BIN, [file], { env, encoding: 'utf8' }, (err, stdout) => err ? reject(err) : resolve(stdout)))
  assert.equal(out.trim(), '--use-system-ca --disable-warning=UNDICI-EHPA')
  assert.equal(seen, 'specboard.invalid:80')
})

test('a signal to its process group stops the server cleanly, as keep_stop, Ctrl-C and closing the terminal send it', { skip, timeout: 180_000 }, async (t) => {
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    const { root, tmp } = fixture(t)
    const { server, exited, output } = await serve(t, root, tmp)
    process.kill(-server.pid, sig)
    const [code, signal] = await exited
    assert.deepEqual([code, signal], [0, null], `${sig}: ${output()}`)
  }
})

test('the server stops when the executable is killed', { skip, timeout: 120_000 }, async (t) => {
  const { root, tmp } = fixture(t)
  const { server, base, output } = await serve(t, root, tmp)
  server.kill('SIGKILL')
  const up = () => fetch(base + '/api/requests').then(() => true, () => false)
  for (const end = Date.now() + 10_000; Date.now() < end && await up();) await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(await up(), false, output())
})

// serve starts `bin/protophor board serve` on root, from another folder, and
// returns its URL; the server stops when the test ends.
async function serve (t, root, cwd) {
  // In its own process group, as keep_start starts it.
  const server = spawn(BIN, ['board', 'serve', '--root', root, '--port', '0'], { cwd, detached: true, env: { ...process.env, ...(browser && { JAM_BROWSER: browser }) } })
  let out = ''
  server.stdout.on('data', (d) => { out += d })
  server.stderr.on('data', (d) => { out += d })
  const exited = once(server, 'exit')
  // After hooks run in the order they were added: the fixture's first.
  t.after(async () => {
    try { process.kill(-server.pid, 'SIGTERM') } catch {}
    await exited
  })
  for (const end = Date.now() + 60_000; Date.now() < end && server.exitCode === null;) {
    const port = /serving .* on http:\/\/127\.0\.0\.1:(\d+)\//.exec(out)?.[1]
    if (port) return { base: `http://127.0.0.1:${port}`, output: () => out, server, exited }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(`bin/protophor is not serving:\n${out}`)
}

const post = async (base, path, body = {}) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()

test('the server from dist/ serves the screen and renders a page with the request applied and a Mermaid block', { skip, timeout: 120_000 }, async (t) => {
  const { root, tmp } = fixture(t)
  const opened = run(['board', 'open', 'COV-1', '--root', root], tmp)
  assert.equal(opened.code, 0, opened.err)
  const { base, output } = await serve(t, root, tmp)
  for (const path of ['/', '/style.css', '/preview.html']) {
    assert.equal(await (await fetch(base + path)).text(), readFileSync(new URL(`../../specboard/client${path === '/' ? '/index.html' : path}`, import.meta.url), 'utf8'))
  }
  assert.match(await (await fetch(base + '/app.js')).text(), /CodeMirror|cm-/)
  // The books' style sheet, from lib/bookbuild/ui/.
  assert.equal(await (await fetch(base + '/ui/markdown/book.css')).text(), readFileSync(join(DIST, 'lib', 'bookbuild', 'ui', 'book.css'), 'utf8'))

  const manual = await post(base, '/api/requests/COV-1/render', { file: 'architecture/manual.md' })
  assert.match(manual.html, /<ins class="overlay-new"[^>]*><span[^>]*>two<\/span><\/ins>/, output())

  const page = 'architecture/manual-diagrams.md'
  const draft = await post(base, '/api/requests/COV-1/render', { file: page })
  assert.deepEqual([draft.diagrams, draft.mermaid], ['draft', true], output())
  if (!browser) return t.skip('no headless Chrome: set JAM_BROWSER')
  const out = await post(base, '/api/requests/COV-1/render', { file: page, diagrams: true })
  assert.equal(out.diagrams, 'rendered', output())
  const src = /<img src="([^"]*_diagrams\/[0-9a-f]+\.svg)" alt="A to B"/.exec(out.html)?.[1]
  assert.ok(src, out.html)
  const svg = await (await fetch(new URL(src, `${base}/site/COV-1${out.url}`))).text()
  assert.match(svg, /<svg/)
})

test('Check builds the books with protophor board build', { skip, timeout: 120_000 }, async (t) => {
  // Only the book build: no Vale or audit.
  const { root, tmp } = fixture(t, { yml: 'checks: {}\n' })
  assert.equal(run(['board', 'open', 'COV-1', '--root', root], tmp).code, 0)
  const { base, output } = await serve(t, root, tmp)
  const res = await post(base, '/api/requests/COV-1/check')
  const findings = JSON.stringify(res.findings, null, 1) + output()
  assert.ok(!res.findings.some((f) => f.tool === 'check' || /build failed|not installed|Cannot find|mmdc/.test(f.message)), findings)
  assert.ok(res.findings.some((f) => f.tool === 'book build' && f.file === INDEX && /gone\.md/.test(f.message)), findings)
  const noChrome = res.findings.filter((f) => /no headless Chrome/.test(f.message))
  if (!browser) return assert.equal(noChrome.length, 1, findings)
  assert.deepEqual(noChrome, [], findings)
  assert.ok(readdirSync(join(root, 'manual', 'build', 'diagrams')).some((f) => f.endsWith('.svg')), findings)
})
