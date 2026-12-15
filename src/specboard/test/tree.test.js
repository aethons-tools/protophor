import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// treeLink stands alone in client/app.js, which needs a browser to load, so
// the test runs its source.
const source = readFileSync(new URL('../client/app.js', import.meta.url), 'utf8')
const fn = /^function treeLink \(it\) \{\n[\s\S]*?\n\}\n/m.exec(source)
assert.ok(fn, 'client/app.js has no `function treeLink (it) {` … `}` at the start of its lines')
const treeLink = new Function(`${fn[0]}return treeLink`)()

test('a page\'s tooltip is its path in the book; its text, its label, else its file name', () => {
  assert.deepEqual(treeLink({ area: 'usage', path: 'usage/jam/serve.md', label: 'Serving' }), { text: 'Serving', name: 'usage/jam/serve.md' })
  assert.deepEqual(treeLink({ area: '', path: 'decisions/0001.md', label: '' }), { text: '0001', name: 'decisions/0001.md' })
})

const fg = /^function fileGroups \(books\) \{\n[\s\S]*?\n\}\n/m.exec(source)
assert.ok(fg, 'client/app.js has no `function fileGroups (books) {` … `}` at the start of its lines')
const fileGroups = new Function(`${fg[0]}return fileGroups`)()

test('the Files view groups the pages by their file\'s folder in the books, a page a request adds where it goes, both sorted by name', () => {
  const page = (source, extra) => ({ source, file: source.replace(/^metafore\/(books|requests\/[^/]+)\//, ''), ...extra })
  const groups = fileGroups([
    { items: [
      { heading: 'Usage' },
      page('metafore/books/architecture/usage/serve.md'),
      page('metafore/books/architecture/manual.md'),
      page('metafore/books/architecture/INDEX.md'),
      page('metafore/requests/COV-2/architecture/manual-boards.md', { flag: 'new' }),
      page('metafore/books/architecture/orphan.md', { removed: true }),
    ] },
    { items: [page('metafore/books/help/index.md')] },
  ])
  assert.deepEqual(groups.map((g) => [g.dir, g.items.map((it) => it.name)]), [
    ['metafore/books/architecture', ['INDEX.md', 'manual-boards.md', 'manual.md', 'orphan.md']],
    ['metafore/books/architecture/usage', ['serve.md']],
    ['metafore/books/help', ['index.md']],
  ])
  assert.equal(groups[0].items[3].removed, true)
  assert.equal(groups[0].items[1].file, 'architecture/manual-boards.md')
  assert.equal(groups[0].items[1].source, 'metafore/requests/COV-2/architecture/manual-boards.md')
})

test('the Files view puts a folder\'s subfolders right after it, never another folder between', () => {
  const page = (source) => ({ source, file: source.replace(/^metafore\/books\//, '') })
  const groups = fileGroups([{ items: [
    page('metafore/books/architecture-old/a.md'),
    page('metafore/books/architecture/usage/serve.md'),
    page('metafore/books/architecture/manual.md'),
  ] }])
  assert.deepEqual(groups.map((g) => g.dir), ['metafore/books/architecture-old', 'metafore/books/architecture', 'metafore/books/architecture/usage'])
})
