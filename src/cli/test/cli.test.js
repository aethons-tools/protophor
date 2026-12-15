// The protophor command from source (protophor.js): each subcommand runs
// its tool on a fixture repository (the spec board's, test/fixture.js in
// src/specboard/). test/dist.test.js runs them from the executable.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { fixture, git } from '../../specboard/test/fixture.js'
import { HELP, protophor } from './helpers.js'

const SRC = fileURLToPath(new URL('../../', import.meta.url))
const skip = (!existsSync(join(SRC, 'node_modules', 'unified')) && 'no src/node_modules: run npm ci in src/') ||
  (!existsSync(join(SRC, 'specboard', 'node_modules', 'yjs')) && 'no src/specboard/node_modules: run npm ci in src/specboard/')
const version = (pkg) => JSON.parse(readFileSync(join(SRC, 'node_modules', pkg, 'package.json'), 'utf8')).version
const own = (dir) => JSON.parse(readFileSync(join(SRC, dir, 'package.json'), 'utf8')).version

const versions = (out) => JSON.parse(readFileSync(join(out, 'catalog.json'), 'utf8')).books.map((b) => [b.name, b.versions.map((v) => v.name)])

test('--version prints the plugin\'s version, the spec board\'s, unified\'s, mermaid-cli\'s and Node\'s', { skip }, () => {
  const r = protophor(['--version'])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, `protophor ${own('cli')}\nspecboard ${own('specboard')}\nunified ${version('unified')}\n@mermaid-js/mermaid-cli ${version('@mermaid-js/mermaid-cli')}\nnode ${process.versions.node}\n`)
})

test('its usage is build, site, request, board and --version', { skip }, (t) => {
  const { tmp } = fixture(t)
  for (const args of [[], ['nothing'], ['--version', 'more']]) {
    const r = protophor(args, { cwd: tmp })
    assert.equal(r.code, 2, args.join(' '))
    assert.deepEqual([...r.err.matchAll(/^(?:protophor: usage:|\s+) protophor (\S+)/gm)].map((m) => m[1]), ['build', 'site', 'request', 'board', '--version'])
  }
})

test('build builds the books in the working tree as the version its branch is', { skip, timeout: 120_000 }, (t) => {
  const { root } = fixture(t, { files: HELP })
  const out = join(root, '.protophor', 'build')
  const r = protophor(['build'], { cwd: join(root, 'metafore') })
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.out, /wrote the team site of metafore\/books\/help \(next\)/)
  assert.deepEqual(versions(out), [['jam', ['next']]])
  git(root, 'checkout', '--quiet', '-b', 'topic/x')
  const topic = protophor(['build', '--root', root])
  assert.equal(topic.code, 0, topic.err + topic.out)
  assert.deepEqual(versions(out), [['jam', ['topic-x']]])
  // Its own --out, --tree and books, as cli.js takes them.
  const own = join(root, 'own')
  const given = protophor(['build', '--out', 'own', '--tree', 'goal', '--requests', 'all', 'metafore/books/help'], { cwd: root })
  assert.equal(given.code, 0, given.err + given.out)
  assert.deepEqual(versions(own), [['jam', ['goal']]])
  // A bad command line is cli.js's.
  const bad = protophor(['build', '--unmarked', 'hide'], { cwd: root })
  assert.equal(bad.code, 2)
  assert.match(bad.err, /--unmarked hide: show or error/)
})

test('build says so in a repository with no books', { skip }, (t) => {
  const { root } = fixture(t, { files: { 'docs/INDEX.md': '# Index\n' } })
  const r = protophor(['build'], { cwd: root })
  assert.equal(r.code, 2)
  assert.match(r.err, /no book in .*: a folder under metafore\/books\/ that holds a book\.yml/)
})

test('site writes the team site from release and main, with Goal, and the customer site from release', { skip, timeout: 180_000 }, (t) => {
  const { root, seed } = fixture(t, { files: HELP, yml: 'site:\n  title: Fixture books\n  customer: {book: help, base: /help/}\n' })
  git(seed, 'push', '--quiet', 'origin', 'main:release')
  git(root, 'fetch', '--quiet', 'origin')
  const team = protophor(['site'], { cwd: root })
  assert.equal(team.code, 0, team.err + team.out)
  assert.match(team.out, /wrote the team site of metafore\/books\/help \(released, next, goal\)/)
  const site = join(root, '.protophor', 'site')
  assert.deepEqual(versions(site), [['jam', ['released', 'next', 'goal']]])
  assert.ok(existsSync(join(site, 'pagefind')))
  // Goal's worktree is gone.
  assert.equal(git(root, 'worktree', 'list').split('\n').length, 1)
  const customer = protophor(['site', '--customer'], { cwd: root })
  assert.equal(customer.code, 0, customer.err + customer.out)
  assert.deepEqual(versions(join(root, '.protophor', 'customer')), [['jam', ['released']]])
  // A --tree replaces the branches, as protophor's site workflow builds its tree.
  const tree = protophor(['site', '--tree', 'next', '--strict', '--out', join(root, 'tree')], { cwd: root })
  assert.equal(tree.code, 0, tree.err + tree.out)
  assert.deepEqual(versions(join(root, 'tree')), [['jam', ['next']]])
})

test('site on a branch builds the books of release and main, not a new one in its working tree', { skip, timeout: 180_000 }, (t) => {
  const { root, seed } = fixture(t, { files: HELP })
  git(seed, 'push', '--quiet', 'origin', 'main:release')
  git(root, 'fetch', '--quiet', 'origin')
  git(root, 'checkout', '--quiet', '-b', 'topic/new')
  mkdirSync(join(root, 'metafore/books/new'))
  writeFileSync(join(root, 'metafore/books/new/book.yml'), readFileSync(join(root, 'metafore/books/help/book.yml')))
  const r = protophor(['site', '--strict'], { cwd: root })
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.out, /wrote the team site of metafore\/books\/help \(released, next, goal\)/)
  // With --tree, the working tree is built, and its new book with it.
  const tree = protophor(['site', '--tree', 'topic', '--out', join(root, 'tree')], { cwd: root })
  assert.match(tree.out, /of metafore\/books\/help, metafore\/books\/new \(topic\)/, tree.err + tree.out)
})

test('site says what is wrong with a --branch that builds no book', { skip }, (t) => {
  const { root } = fixture(t, { files: HELP })
  for (const [b, want] of [
    ['main', /^protophor: --branch main: not <branch>=<version>$/m],
    ['=x', /^protophor: --branch =x: not <branch>=<version>$/m],
    ['nosuch=x', /^protophor: no branch nosuch, nor origin\/nosuch: no book to build$/m]
  ]) {
    const r = protophor(['site', '--branch', b], { cwd: root })
    assert.equal(r.code, 2, b)
    assert.match(r.err, want, b)
  }
})

test('site leaves no Goal folder behind when it can\'t check main out', { skip }, (t) => {
  const { root } = fixture(t, { files: HELP })
  const tmp = mkdtempSync(join(tmpdir(), 'protophor-test-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  // git worktree add can't make .git/worktrees/.
  writeFileSync(join(root, '.git', 'worktrees'), '')
  const r = protophor(['site'], { cwd: root, env: { TMPDIR: tmp } })
  assert.equal(r.code, 2, r.err + r.out)
  assert.match(r.err, /can't check out main for Goal/)
  assert.deepEqual(readdirSync(tmp), [])
})

test('request runs the request commands in the repository', { skip }, (t) => {
  const { root } = fixture(t)
  const check = protophor(['request', 'check'], { cwd: join(root, 'metafore') })
  assert.equal(check.code, 0, check.err + check.out)
  assert.match(check.out, /^request check: 0 errors/m)
  const overlay = protophor(['request', 'overlay', 'architecture/manual.md', 'COV-1', '--root', root])
  assert.equal(overlay.code, 0, overlay.err)
  assert.match(overlay.out, /First .*two.* step/)
  const bad = protophor(['request', 'apply'], { cwd: root })
  assert.equal(bad.code, 2)
  assert.match(bad.err, /usage: cli\.js apply/)
  // The repository goes in front: what follows a -- stays the command's.
  const dashes = protophor(['request', 'check', '--'], { cwd: root })
  assert.equal(dashes.code, 0, dashes.err + dashes.out)
  // A --root after a -- is no --root: the repository still goes in front.
  const page = protophor(['request', 'overlay', '--', '--root', 'COV-1'], { cwd: join(root, 'metafore') })
  assert.equal(page.code, 1, page.err + page.out)
  assert.match(page.err, /overlay --root: no such page with COV-1 applied/)
})

test('a tool stopped by a signal exits 128 and the signal\'s number, as a shell says', (t) => {
  // A book build whose request commands stop on SIGINT, as on Ctrl-C.
  const bookbuild = mkdtempSync(join(tmpdir(), 'protophor-test-'))
  t.after(() => rmSync(bookbuild, { recursive: true, force: true }))
  writeFileSync(join(bookbuild, 'options.js'), "export const USAGE = ''\n")
  mkdirSync(join(bookbuild, 'requests'))
  writeFileSync(join(bookbuild, 'requests', 'cli.js'), "process.kill(process.pid, 'SIGINT')\n")
  const cli = new URL('../cli.js', import.meta.url).href
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `(await import(${JSON.stringify(cli)})).run(['request', 'check'], { bookbuild: ${JSON.stringify(bookbuild)} })`])
  assert.equal(r.status, 130, String(r.stderr))
})

test('board runs the spec board\'s commands in the repository', { skip }, (t) => {
  const { root, tmp } = fixture(t)
  const made = protophor(['board', 'new', 'COV-700', '--title', 'Board', '--changelog', 'A board'], { cwd: root })
  assert.equal(made.code, 0, made.err)
  assert.match(made.out, /started COV-700 on manual\/request-COV-700/)
  assert.ok(existsSync(join(root, '.specboard/worktrees/COV-700/metafore/requests/COV-700/request.yml')))
  const opened = protophor(['board', 'open', 'COV-1', '--root', root], { cwd: tmp })
  assert.equal(opened.code, 0, opened.err)
  assert.match(opened.out, /opened COV-1 on manual\/request-COV-1/)
  const usage = protophor(['board'], { cwd: root })
  assert.equal(usage.code, 2)
  assert.match(usage.err, /^usage: protophor board serve/)
})

test('a protophor.yml with an unknown key stops build and site', { skip }, (t) => {
  const { root } = fixture(t, { files: HELP })
  writeFileSync(join(root, 'protophor.yml'), 'books: [help]\n')
  for (const cmd of ['build', 'site']) {
    const r = protophor([cmd], { cwd: root })
    assert.equal(r.code, 2, cmd)
    assert.match(r.err, /protophor\.yml/, cmd)
  }
})
