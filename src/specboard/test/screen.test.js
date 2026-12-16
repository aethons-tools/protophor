import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import * as requests from '../src/requests.js'
import { createApp } from '../src/server.js'
import { fixture } from './fixture.js'

// The screen in a browser: the kit's headless Chrome, or $JAM_BROWSER, run
// by src/'s puppeteer (the book build's, for Mermaid). With none, the tests
// skip, but in CI they fail: there, a Chrome gone from its path is a fault.
const KIT = '/opt/chrome-headless-shell/chrome-headless-shell'
const browserPath = process.env.JAM_BROWSER || [KIT].find(existsSync)
const skip = browserPath || process.env.CI ? false : 'no headless Chrome: set JAM_BROWSER'

// serve opens COV-1 and starts COV-2, which adds a page, on a server with
// the client bundled; it returns a page of a browser.
async function serve (t) {
  const { root, defer } = fixture(t)
  const app = await createApp({ root, log: () => {}, checkpoints: { sweep: 3_600_000 } })
  const server = await app.listen(0)
  defer(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    assert.equal(res.status, 200, `${method} ${path}: ${await res.clone().text()}`)
    return res.json()
  }
  await call('POST', '/api/requests/COV-1/open', {})
  await call('POST', '/api/requests', { id: 'COV-2', title: 'Boards', changelog: 'A page on boards' })
  await call('POST', '/api/requests/COV-2/pages', { book: 'architecture', area: '', path: 'manual-boards.md', title: 'Boards' })
  assert.ok(browserPath, `no headless Chrome at ${KIT}: set JAM_BROWSER`)
  const { default: puppeteer } = await import('puppeteer')
  const browser = await puppeteer.launch({ executablePath: browserPath, args: ['--no-sandbox'] })
  t.after(() => browser.close())
  const page = await browser.newPage()
  // Short, so the tree scrolls.
  await page.setViewport({ width: 1200, height: 240 })
  return { root, base, call, page }
}

const path = (page) => page.$eval('#path', (e) => e.textContent)
const treeFiles = (page) => page.$$eval('#tree a[data-file]', (as) => as.map((a) => a.dataset.file))
const current = (page) => page.$$eval('#tree a.on', (as) => as.map((a) => a.dataset.file))

test('the URL holds the request and the page: a load opens them, a click adds a history entry, Back returns', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await page.goto(`${base}/?request=COV-2&page=${encodeURIComponent('architecture/manual.md')}`)
  await page.waitForFunction(() => document.querySelector('#tree a.on'))
  assert.equal(await page.$eval('#request', (e) => e.value), 'COV-2')
  assert.match(await page.$eval('#rtitle', (e) => e.textContent), /^COV-2: Boards/)
  assert.ok((await treeFiles(page)).includes('architecture/manual-boards.md'))
  assert.equal(await path(page), 'metafore/books/architecture/manual.md')
  assert.deepEqual(await current(page), ['architecture/manual.md'])

  await page.click('#tree a[data-file="architecture/INDEX.md"]')
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'metafore/books/architecture/INDEX.md')
  assert.deepEqual(new URL(page.url()).searchParams.get('page'), 'architecture/INDEX.md')
  assert.deepEqual(await current(page), ['architecture/INDEX.md'])

  await page.goBack()
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'metafore/books/architecture/manual.md')
  assert.deepEqual(await current(page), ['architecture/manual.md'])
  assert.equal(new URL(page.url()).searchParams.get('request'), 'COV-2')

  // Without one in the URL, the first request opens, and the URL names it.
  await page.goto(base)
  await page.waitForFunction(() => new URLSearchParams(location.search).get('request') === 'COV-1')
  assert.ok(!(await treeFiles(page)).includes('architecture/manual-boards.md'))
  // Choosing another request is a history entry too.
  await page.select('#request', 'COV-2')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('request') === 'COV-2' && document.querySelector('#tree a[data-file="architecture/manual-boards.md"]'))
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('#request').value === 'COV-1' && !document.querySelector('#tree a[data-file="architecture/manual-boards.md"]'))
})

test('the tree stays put: a click marks the page in it, and a poll with no change keeps its nodes and scroll', { skip, timeout: 120_000 }, async (t) => {
  const { base, call, page } = await serve(t)
  await page.goto(`${base}/?request=COV-1`)
  await page.waitForFunction(() => document.querySelector('#tree a[data-file]'))
  const tree = await page.$('#tree')
  assert.ok(await tree.evaluate((e) => e.scrollHeight > e.clientHeight), 'the tree does not scroll')
  const tag = () => page.$eval('#tree a[data-file="architecture/usage/serve.md"]', (a) => { a.tagged = true })
  const tagged = () => page.$eval('#tree a[data-file="architecture/usage/serve.md"]', (a) => a.tagged === true)
  await tag()
  await page.click('#tree a[data-file="architecture/usage/serve.md"]')
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'metafore/books/architecture/usage/serve.md')
  assert.ok(await tagged(), 'a click built the tree again')
  assert.deepEqual(await current(page), ['architecture/usage/serve.md'])

  await tree.evaluate((e) => { e.scrollTop = 40 })
  const poll = async () => {
    await page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/tree'), { timeout: 15_000 })
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  await poll()
  assert.ok(await tagged(), 'a poll with no change built the tree again')
  assert.equal(await tree.evaluate((e) => e.scrollTop), 40)

  // A poll after a change builds it again, still scrolled where it was.
  await call('POST', '/api/requests/COV-1/pages', { book: 'architecture', area: '', path: 'manual-later.md', title: 'Later' })
  await page.waitForFunction(() => document.querySelector('#tree a[data-file="architecture/manual-later.md"]'), { timeout: 15_000 })
  assert.equal(await tagged(), false)
  assert.equal(await tree.evaluate((e) => e.scrollTop), 40)
  assert.deepEqual(await current(page), ['architecture/usage/serve.md'])
})

test('another request\'s tree opens at its top', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await page.goto(`${base}/?request=COV-1`)
  await page.waitForFunction(() => document.querySelector('#tree a[data-file]'))
  const tree = await page.$('#tree')
  await tree.evaluate((e) => { e.scrollTop = 40 })
  await page.select('#request', 'COV-2')
  await page.waitForFunction(() => document.querySelector('#tree a[data-file="architecture/manual-boards.md"]'))
  assert.equal(await tree.evaluate((e) => e.scrollTop), 0)
})

test('the Files view: the pages by their file in the books, a page the request adds where it goes, kept in the URL', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await page.goto(`${base}/?request=COV-2&page=${encodeURIComponent('architecture/manual-boards.md')}`)
  await page.waitForFunction(() => document.querySelector('#tree a.on'))
  assert.equal(await path(page), 'metafore/requests/COV-2/architecture/manual-boards.md')
  const pressed = () => page.evaluate(() => ['vpages', 'vfiles'].map((id) => document.getElementById(id).getAttribute('aria-pressed')))
  assert.deepEqual(await pressed(), ['true', 'false'])
  await page.click('#vfiles')
  await page.waitForFunction(() => document.querySelector('#tree h4.dir'))
  assert.equal(new URL(page.url()).searchParams.get('view'), 'files')
  assert.deepEqual(await pressed(), ['false', 'true'])
  const groups = await page.$$eval('#tree h4.dir', (hs) => hs.map((h) => {
    const names = []
    for (let n = h.nextElementSibling; n && n.tagName === 'A'; n = n.nextElementSibling) names.push(n.firstChild.textContent)
    return [h.textContent, names]
  }))
  assert.ok(!groups.some(([dir]) => dir.startsWith('metafore/requests/')))
  const books = groups.find(([dir]) => dir === 'metafore/books/architecture/')[1]
  assert.ok(books.includes('manual.md') && books.includes('manual-boards.md'))
  assert.equal(await page.$eval('#tree a[data-file="architecture/manual-boards.md"]', (a) => a.title), 'metafore/requests/COV-2/architecture/manual-boards.md (new)')
  assert.deepEqual(await current(page), ['architecture/manual-boards.md'])
  // A reload keeps the view; Pages takes it out of the URL.
  await page.reload()
  await page.waitForFunction(() => document.querySelector('#tree h4.dir') && document.querySelector('#tree a.on'))
  await page.click('#vpages')
  await page.waitForFunction(() => !document.querySelector('#tree h4.dir') && document.querySelector('#tree a[data-file]'))
  assert.equal(new URL(page.url()).searchParams.get('view'), null)
})

test('Back and Forward leave the tree\'s view and fold as they are', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await page.goto(`${base}/?request=COV-1&page=${encodeURIComponent('architecture/manual.md')}`)
  await page.waitForFunction(() => document.querySelector('#tree a.on'))
  await page.click('#tree a[data-file="architecture/INDEX.md"]')
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'metafore/books/architecture/INDEX.md')
  await page.click('#vfiles')
  await page.click('#fold')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('tree') === 'folded')
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'metafore/books/architecture/manual.md')
  assert.ok(await page.$('#tree h4.dir'), 'Back took the Files view away')
  assert.ok(await page.$eval('#cols', (e) => e.classList.contains('folded')), 'Back opened the tree')
  const q = new URL(page.url()).searchParams
  assert.deepEqual([q.get('page'), q.get('view'), q.get('tree')], ['architecture/manual.md', 'files', 'folded'])
  await page.goForward()
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'metafore/books/architecture/INDEX.md')
  assert.ok(await page.$('#tree h4.dir'))
  assert.ok(await page.$eval('#cols', (e) => e.classList.contains('folded')))
})

test('folding the tree keeps the open page as it is, and stays in the URL', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await openManual(page, base)
  await tag(page)
  const width = () => page.$eval('.treecol', (e) => e.getBoundingClientRect().width)
  const wide = await width()
  const fold = () => page.$eval('#fold', (b) => [b.getAttribute('aria-expanded'), b.getAttribute('aria-label')])
  assert.deepEqual(await fold(), ['true', 'Hide the pages'])
  await page.click('#fold')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('tree') === 'folded')
  assert.deepEqual(await fold(), ['false', 'Show the pages'])
  assert.ok(await width() < 50, `the folded tree is ${await width()} px wide`)
  assert.equal(await page.$eval('#tree', (e) => e.offsetParent), null)
  assert.ok(await tagged(page), 'folding painted the page again')
  assert.equal(await path(page), 'metafore/books/architecture/manual.md')
  assert.equal(new URL(page.url()).searchParams.get('page'), 'architecture/manual.md')
  // A reload keeps it folded, and the page.
  await page.reload()
  await page.waitForFunction(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine'))
  assert.ok(await width() < 50)
  await tag(page)
  await page.click('#fold')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('tree') === null)
  assert.equal(await width(), wide)
  assert.ok(await tagged(page), 'opening the tree painted the page again')
  assert.deepEqual(await current(page), ['architecture/manual.md'])
})

// The open page, in the frame: openManual opens COV-1's manual.md, whose
// slot 1 renders `two`. select selects text, from offset from to offset to
// of the element at css (a caret when they're one); selected is the
// selection as {text, at: the text of the element it starts in, offset};
// tag marks the page's elements, and tagged says whether they're those.
async function openManual (page, base) {
  await page.goto(`${base}/?request=COV-1&page=${encodeURIComponent('architecture/manual.md')}`)
  await page.waitForFunction(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine')?.textContent === 'two')
}
const select = (page, css, from, to = from) => page.evaluate((css, from, to) => {
  const doc = document.getElementById('frame').contentDocument
  const text = doc.createTreeWalker(doc.querySelector(css), NodeFilter.SHOW_TEXT).nextNode()
  doc.getSelection().setBaseAndExtent(text, from, text, to)
}, css, from, to)
const selected = (page) => page.evaluate(() => {
  const sel = document.getElementById('frame').contentDocument.getSelection()
  return { text: sel.toString(), at: sel.anchorNode?.parentElement?.textContent ?? null, offset: sel.anchorOffset, collapsed: sel.isCollapsed }
})
const tag = (page) => page.evaluate(() => { for (const e of document.getElementById('frame').contentDocument.querySelectorAll('#doc *')) e.tagged = true })
const tagged = (page) => page.evaluate(() => [...document.getElementById('frame').contentDocument.querySelectorAll('#doc *')].every((e) => e.tagged === true))
const slotText = (page) => page.evaluate(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine')?.textContent)
test('a page the request adds shows at once, all its text marked added, as an insert is', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await page.goto(`${base}/?request=COV-2`)
  await page.waitForFunction(() => document.querySelector('#tree a[data-file]'))
  await page.click('#newpage')
  await page.waitForSelector('#mform input[name="path"]')
  await page.type('#mform input[name="path"]', 'manual-cards.md')
  await page.type('#mform input[name="title"]', 'Cards')
  await page.click('#mok')
  await page.waitForFunction(() => document.getElementById('frame').contentDocument?.querySelector('#doc.specboard-new h1 span'), { timeout: 15_000 })
  const styles = await page.evaluate(() => {
    const doc = document.getElementById('frame').contentDocument
    const look = (e) => { const s = doc.defaultView.getComputedStyle(e); return [s.backgroundColor, s.boxShadow] }
    const ins = doc.createElement('ins')
    ins.className = 'sb-insert'
    doc.getElementById('doc').append(ins)
    const want = look(ins)
    ins.remove()
    return { want, heading: look(doc.querySelector('#doc h1 span')) }
  })
  assert.deepEqual(styles.heading, styles.want)
  assert.equal(await path(page), 'metafore/requests/COV-2/architecture/manual-cards.md')
})

test('on a page the request adds, a list item\'s own text before a list in it shows green too', { skip, timeout: 120_000 }, async (t) => {
  const { root, base, page } = await serve(t)
  const file = join(requests.worktree(root, 'COV-2'), 'metafore/requests/COV-2/architecture/manual-boards.md')
  writeFileSync(file, readFileSync(file, 'utf8') + '\n- Outer\n  - Inner\n')
  await page.goto(`${base}/?request=COV-2&page=${encodeURIComponent('architecture/manual-boards.md')}`)
  await page.waitForFunction(() => document.getElementById('frame').contentDocument?.querySelector('#doc.specboard-new li li'), { timeout: 15_000 })
  const styles = await page.evaluate(() => {
    const doc = document.getElementById('frame').contentDocument
    const look = (e) => { const s = doc.defaultView.getComputedStyle(e); return [s.backgroundColor, s.boxShadow] }
    const outer = doc.querySelector('#doc li')
    const own = [...outer.childNodes].find((n) => n.textContent.trim() === 'Outer')
    return { own: own.nodeType === 1 ? look(own) : null, inner: look(doc.querySelector('#doc li li span')) }
  })
  assert.ok(styles.own, 'the list item\'s own text is in no element')
  assert.deepEqual(styles.own, styles.inner)
})

// edit changes slot 1's text on disk, as the session would.
function edit (root, text) {
  const file = join(requests.worktree(root, 'COV-1'), 'metafore/requests/COV-1/request.yml')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/text: .*/, `text: ${text}`))
}

test('a render that paints the same leaves the page and its caret as they are', { skip, timeout: 120_000 }, async (t) => {
  const { base, call, page } = await serve(t)
  await openManual(page, base)
  await select(page, '#doc h2', 2)
  await tag(page)
  // A new page moves the generation; manual.md renders the same.
  const rendered = page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/render'), { timeout: 15_000 })
  await call('POST', '/api/requests/COV-1/pages', { book: 'architecture', area: '', path: 'manual-later.md', title: 'Later' })
  await rendered
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.ok(await tagged(page), 'the page was painted again')
  assert.deepEqual(await selected(page), { text: '', at: 'Steps', offset: 2, collapsed: true })
})

test('with text selected, an edit to another page leaves the page and the selection as they are, with no notice', { skip, timeout: 120_000 }, async (t) => {
  const { base, call, page } = await serve(t)
  await openManual(page, base)
  await select(page, '#doc h1', 0, 6)
  await tag(page)
  const rendered = page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/render'), { timeout: 15_000 })
  await call('POST', '/api/requests/COV-1/pages', { book: 'architecture', area: '', path: 'manual-later.md', title: 'Later' })
  await rendered
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.ok(await tagged(page), 'the page was painted again')
  assert.equal(await page.$eval('#issues', (e) => e.textContent), '')
  assert.deepEqual(await selected(page), { text: 'Manual', at: 'Manual', offset: 0, collapsed: false })
})

test('a render held while text is selected shows once focus moves to the panel', { skip, timeout: 120_000 }, async (t) => {
  const { root, base, page } = await serve(t)
  await openManual(page, base)
  await select(page, '#doc h1', 0, 6)
  edit(root, 'three')
  await page.waitForFunction(() => document.getElementById('issues').textContent.includes('clear the selection'), { timeout: 15_000 })
  assert.equal(await slotText(page), 'two')
  // Enter opens the change dialog, and focus goes to its text.
  await page.evaluate(() => document.getElementById('frame').contentDocument.getElementById('doc').focus())
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.activeElement?.id === 'ptext')
  await page.waitForFunction(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine')?.textContent === 'three', { timeout: 5_000 })
  assert.equal(await page.$eval('#issues', (e) => e.textContent), '')
})

test('a render that paints anew puts the selection back by its places', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await openManual(page, base)
  // The person opens the change and types in it, with text on the page selected.
  await page.evaluate(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine').click())
  await page.waitForSelector('#peditor .cm-content[contenteditable="true"]')
  await select(page, '#doc h2', 1, 4)
  await tag(page)
  await page.focus('#peditor .cm-content')
  await page.keyboard.press('End')
  await page.keyboard.type('X')
  await page.waitForFunction(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine')?.textContent === 'twoX', { timeout: 15_000 })
  assert.equal(await tagged(page), false)
  assert.deepEqual(await selected(page), { text: 'tep', at: 'Steps', offset: 1, collapsed: false })
})

test('a selection in a change\'s new text comes back on the same text after an edit before it', { skip, timeout: 120_000 }, async (t) => {
  const { base, page } = await serve(t)
  await openManual(page, base)
  await page.evaluate(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine').click())
  await page.waitForSelector('#peditor .cm-content[contenteditable="true"]')
  await select(page, '#doc ins.sb-mine', 1, 3)
  await page.focus('#peditor .cm-content')
  await page.keyboard.press('Home')
  await page.keyboard.type('QQ')
  await page.waitForFunction(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine')?.textContent === 'QQtwo', { timeout: 15_000 })
  assert.deepEqual(await selected(page), { text: 'wo', at: 'QQtwo', offset: 3, collapsed: false })
})

test('an edit made elsewhere waits while text on the page is selected, and shows once it\'s cleared', { skip, timeout: 120_000 }, async (t) => {
  const { root, base, page } = await serve(t)
  await openManual(page, base)
  await select(page, '#doc h1', 0, 6)
  await tag(page)
  edit(root, 'three')
  // The server tells of the change, and a poll sees it.
  await page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/tree'), { timeout: 15_000 })
  await page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/tree'), { timeout: 15_000 })
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(await slotText(page), 'two')
  assert.ok(await tagged(page), 'the page was painted again')
  assert.equal(await page.$eval('#issues', (e) => e.textContent), 'The page changed: clear the selection to see it.')
  assert.deepEqual(await page.$eval('#issues', (e) => [e.getAttribute('role'), e.getAttribute('aria-live')]), ['status', 'polite'])
  // Held, the page isn't rendered again on each poll.
  let renders = 0
  const count = (r) => { if (r.url().endsWith('/api/requests/COV-1/render')) renders++ }
  page.on('response', count)
  await page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/tree'), { timeout: 15_000 })
  await page.waitForResponse((r) => r.url().endsWith('/api/requests/COV-1/tree'), { timeout: 15_000 })
  await new Promise((resolve) => setTimeout(resolve, 300))
  page.off('response', count)
  assert.equal(renders, 0)
  assert.deepEqual(await selected(page), { text: 'Manual', at: 'Manual', offset: 0, collapsed: false })

  await select(page, '#doc h1', 3)
  await page.waitForFunction(() => document.getElementById('frame').contentDocument.querySelector('#doc ins.sb-mine')?.textContent === 'three', { timeout: 15_000 })
  assert.deepEqual(await selected(page), { text: '', at: 'Manual', offset: 3, collapsed: true })
  assert.equal(await page.$eval('#issues', (e) => e.textContent), '')
})
