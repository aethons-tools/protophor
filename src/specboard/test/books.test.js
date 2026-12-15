import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import * as books from '../src/books.js'
import { Catalog } from '../src/catalog.js'
import { bookbuild } from '../src/render.js'
import * as requests from '../src/requests.js'
import { fixture, hash } from './fixture.js'

const ARCH = 'metafore/books/architecture'

// open opens COV-1 and returns its worktree and a Catalog of it.
async function open (t, { load } = {}) {
  const { root } = fixture(t)
  await requests.open(root, 'COV-1')
  const wt = requests.worktree(root, 'COV-1')
  const tmp = join(root, '.specboard/tmp/catalogs')
  const logs = []
  const catalog = () => new Catalog(wt, 'COV-1', { tmp, log: (m) => logs.push(m), ...(load && { load }) }).load()
  return { root, wt, tmp, logs, catalog }
}

const names = (book) => book.items.map((it) => it.heading ? `.${it.heading}` : `${'*'.repeat(it.depth)}${it.path}${it.flag ? ` ${it.flag}` : ''}`)

test('the tree: each book\'s nav.md files in order and depth, then pages no nav lists, with the request\'s flags', async (t) => {
  const { catalog } = await open(t)
  const [arch, help] = books.tree(await catalog())
  assert.equal(arch.book, 'architecture')
  assert.equal(arch.title, 'Architecture')
  assert.deepEqual(arch.areas, ['', 'usage'])
  assert.deepEqual(names(arch), [
    '*INDEX.md', '**manual.md changed', '***manual-diagrams.md', '.Decisions', '*decisions/0001.md',
    '.Usage', '*usage/serve.md',
    '.Not in nav', '*orphan.md',
  ])
  // Labels: the nav entry's text, else the page's title, else its file name.
  assert.deepEqual(arch.items.filter((it) => !it.heading).map((it) => it.label),
    ['Index', 'The manual', 'Diagrams', 'ADR 1', 'Serving', 'orphan'])
  assert.equal(arch.items[0].file, 'architecture/INDEX.md')
  // A page on main is in the repository under metafore/books/.
  assert.equal(arch.items[0].source, 'metafore/books/architecture/INDEX.md')
  assert.equal(arch.items.find((it) => it.path === 'usage/serve.md').area, 'usage')
  assert.deepEqual(arch.attachments, { '': ['proto.html'], usage: ['serve.html'] })
  assert.deepEqual([help.title, names(help)], ['Jam manual', ['*index.md']])
})

test('a page the request adds is in the tree with +, and a page it removes under Removed', async (t) => {
  const { wt, catalog } = await open(t)
  const dir = join(wt, 'metafore/requests/COV-1')
  mkdirSync(join(dir, 'architecture/usage'), { recursive: true })
  writeFileSync(join(dir, 'architecture/usage/new.md'), '---\n---\n# New\n')
  writeFileSync(join(dir, 'request.yml'), `title: One step
changelog: The manual counts its steps
removes:
  architecture/orphan.md: ${hash('No title here.')}
slots:
  1:
    anchored: ${hash('one')}
    text: two
`)
  const c = await catalog()
  assert.equal(c.left, null, JSON.stringify(c.left))
  const [arch] = books.tree(c)
  assert.deepEqual(names(arch), [
    '*INDEX.md', '**manual.md changed', '***manual-diagrams.md', '.Decisions', '*decisions/0001.md',
    '.Usage', '*usage/serve.md',
    '.Not in nav', '*usage/new.md new',
    '.Removed', '*orphan.md removed',
  ])
  assert.equal(arch.items.at(-1).removed, true)
  // A page the request adds is in the repository in the request's
  // directory; a page it removes, still in the books.
  assert.equal(arch.items.find((it) => it.path === 'usage/new.md').source, 'metafore/requests/COV-1/architecture/usage/new.md')
  assert.equal(arch.items.find((it) => it.path === 'manual.md').source, 'metafore/books/architecture/manual.md')
  assert.equal(arch.items.at(-1).source, 'metafore/books/architecture/orphan.md')
  assert.ok(c.page('architecture/usage/new.md'))
  assert.equal(c.page('architecture/orphan.md'), null)
})

test('the catalog follows the worktree: a page added on disk, and a slot changed, show once it reads them again', async (t) => {
  const { wt, catalog, tmp } = await open(t)
  const c = await catalog()
  let changed = 0
  c.watch(() => changed++)
  const page = () => c.page('architecture/manual.md').catalog.pages.get('manual.md').text
  assert.match(page(), /:overlay\[two\]\{req=COV-1 slot=1\}/)
  const generation = c.generation
  writeFileSync(join(wt, ARCH, 'added.md'), '---\n---\n# Added\n')
  writeFileSync(join(wt, 'metafore/requests/COV-1/request.yml'), `title: One step
changelog: The manual counts its steps
slots:
  1:
    anchored: ${hash('one')}
    text: three
`)
  for (const end = Date.now() + 10_000; Date.now() < end && !/three/.test(page());) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(changed >= 1)
  assert.ok(c.generation > generation)
  assert.ok(c.page('architecture/added.md'))
  assert.match(page(), /:overlay\[three\]\{req=COV-1 slot=1\}/)
  // A sync writes the books that changed applied, here architecture, not
  // help; the folders it replaced go at the next sync.
  await c.settled()
  assert.equal(readdirSync(tmp).length, 3)
  await c.sync()
  assert.equal(readdirSync(tmp).length, 2)
  c.close()
  await c.settled()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(existsSync(tmp) ? readdirSync(tmp).length : 0, 0)
})

test('a sync reads again only the books that changed, and the watcher hears no sync\'s links', async (t) => {
  const { wt, catalog, tmp } = await open(t)
  const c = await catalog()
  let changed = 0
  c.watch(() => changed++)
  const [arch, help] = [c.books.get('architecture'), c.books.get('help')]
  // Nothing changed: the books stay as they are, and no folder is written.
  await c.sync()
  assert.equal(c.books.get('architecture'), arch)
  assert.equal(c.books.get('help'), help)
  assert.equal(readdirSync(tmp).length, 2)
  // An image of architecture changed: architecture is read again, help not.
  writeFileSync(join(wt, ARCH, 'images/pic.png'), 'another png\n')
  for (const end = Date.now() + 10_000; Date.now() < end && !changed;) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(changed, 1)
  assert.notEqual(c.books.get('architecture'), arch)
  assert.equal(c.books.get('help'), help)
  assert.equal(c.page('architecture/INDEX.md').catalog.files.get('images/pic.png').read().toString(), 'another png\n')
  // The sync linked architecture's files again, which the watcher hears;
  // their stamps say nothing changed, so no other sync runs.
  await new Promise((resolve) => setTimeout(resolve, 1000))
  await c.settled()
  assert.equal(changed, 1)
  c.close()
})

test('a file replaced by renaming, with the same size and mtime, reads the book again', async (t) => {
  const { wt, catalog } = await open(t)
  const pic = join(wt, ARCH, 'images/pic.png')
  utimesSync(pic, 1_700_000_000, 1_700_000_000)
  const c = await catalog()
  const arch = c.books.get('architecture')
  // rsync -a: a new file of the same size, its mtime kept, renamed in.
  writeFileSync(pic + '.tmp', 'gif\n')
  utimesSync(pic + '.tmp', 1_700_000_000, 1_700_000_000)
  renameSync(pic + '.tmp', pic)
  await c.sync()
  assert.notEqual(c.books.get('architecture'), arch)
  assert.equal(c.page('architecture/INDEX.md').catalog.files.get('images/pic.png').read().toString(), 'gif\n')
  c.close()
})

test('until a sync ends, the request as overlay() applied it is the last sync\'s, as the books are', async (t) => {
  // The book build's catalog() runs in the sync's loop over the books, after
  // overlay() has applied the request again: it sees what a render would.
  const seen = []
  let c = null
  const load = async () => {
    const bb = await bookbuild()
    return {
      ...bb,
      catalog: (dir) => {
        if (c) seen.push([c.requests.get('COV-1').slots.get('1').text, c.added.has('architecture/new.md'), c.changes.added.length])
        return bb.catalog(dir)
      },
    }
  }
  const { wt, catalog } = await open(t, { load })
  c = await catalog()
  seen.length = 0
  const dir = join(wt, 'metafore/requests/COV-1')
  mkdirSync(join(dir, 'architecture'), { recursive: true })
  writeFileSync(join(dir, 'architecture/new.md'), '---\n---\n# New\n')
  writeFileSync(join(dir, 'request.yml'), `title: One step
changelog: The manual counts its steps
slots:
  1:
    anchored: ${hash('one')}
    text: three
`)
  await c.sync()
  assert.deepEqual(seen, [['two', false, 0]])
  assert.equal(c.requests.get('COV-1').slots.get('1').text, 'three')
  assert.equal(c.added.get('architecture/new.md'), 'COV-1')
  assert.deepEqual(c.changes.added, ['architecture/new.md'])
})

test('a request overlay leaves out renders as-is, and says why', async (t) => {
  const { wt, catalog } = await open(t)
  writeFileSync(join(wt, 'metafore/requests/COV-1/request.yml'), 'title: One step\nchangelog: The manual counts its steps\nslots:\n  1:\n    bogus: 1\n')
  const c = await catalog()
  assert.equal(c.left.reason, 'errors')
  assert.deepEqual(c.changes, { changed: [], added: [], removed: [] })
  assert.doesNotMatch(c.page('architecture/manual.md').catalog.pages.get('manual.md').text, /:overlay/)
})

test('a book that does not load is in the tree with no pages and why, logged once', async (t) => {
  const { wt, catalog, logs } = await open(t)
  writeFileSync(join(wt, ARCH, 'book.yml'), 'name: architecture\nnav: [nav.md\n')
  const c = await catalog()
  const [arch, help] = books.tree(c)
  assert.deepEqual([arch.book, arch.items, arch.areas], ['architecture', [], []])
  assert.match(arch.error, /^architecture\/book\.yml: /)
  assert.equal(help.items.length, 1)
  await c.sync()
  assert.equal(logs.filter((m) => /architecture\/book\.yml/.test(m)).length, 1)
  assert.match(c.error('architecture/INDEX.md'), /book\.yml/)
})

test('when the book build does not load, the books wait and say why', async (t) => {
  const { catalog, logs } = await open(t, { load: async () => { throw new Error('no unified') } })
  const c = await catalog()
  assert.match(c.state('architecture').error, /the book build did not load .*no unified/)
  assert.equal(logs.length, 1)
  assert.ok(await bookbuild())
})
