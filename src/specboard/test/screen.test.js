import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { createApp } from '../src/server.js'
import { fixture } from './fixture.js'

// The screen in a browser: the kit's headless Chrome, or $JAM_BROWSER, run
// by src/'s puppeteer (the book build's, for Mermaid).
const browserPath = process.env.JAM_BROWSER || ['/opt/chrome-headless-shell/chrome-headless-shell'].find(existsSync)
const skip = browserPath ? false : 'no headless Chrome: set JAM_BROWSER'

// serve opens COV-1 and starts COV-2, which adds a page, on a server with
// the client bundled; it returns a page of a browser.
async function serve (t) {
  const { root } = fixture(t)
  const app = await createApp({ root, log: () => {}, checkpoints: { sweep: 3_600_000 } })
  const server = await app.listen(0)
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    assert.equal(res.status, 200, `${method} ${path}: ${await res.clone().text()}`)
    return res.json()
  }
  await call('POST', '/api/requests/COV-1/open', {})
  await call('POST', '/api/requests', { id: 'COV-2', title: 'Boards', changelog: 'A page on boards' })
  await call('POST', '/api/requests/COV-2/pages', { book: 'architecture', area: '', path: 'manual-boards.md', title: 'Boards' })
  const { default: puppeteer } = await import('puppeteer')
  const browser = await puppeteer.launch({ executablePath: browserPath, args: ['--no-sandbox'] })
  t.after(() => browser.close())
  const page = await browser.newPage()
  // Short, so the tree scrolls.
  await page.setViewport({ width: 1200, height: 240 })
  return { base, call, page }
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
  assert.equal(await path(page), 'architecture/manual.md')
  assert.deepEqual(await current(page), ['architecture/manual.md'])

  await page.click('#tree a[data-file="architecture/INDEX.md"]')
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'architecture/INDEX.md')
  assert.deepEqual(new URL(page.url()).searchParams.get('page'), 'architecture/INDEX.md')
  assert.deepEqual(await current(page), ['architecture/INDEX.md'])

  await page.goBack()
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'architecture/manual.md')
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
  await page.waitForFunction(() => document.querySelector('#path').textContent === 'architecture/usage/serve.md')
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
