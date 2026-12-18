// requests/overlay.js: Overlay (metafore-requests.md in the architecture book,
// "The commands", after the book-as-home design's §6 "Metafore"): the pages
// with the chosen requests applied in memory, in `after` order, so a reviewer
// sees a request rendered. It changes nothing on disk.
//
// The marked text keeps what each request changed in view, as directives the
// book build's plugins/overlay.js renders:
//   ::overlay{req=… kind=new} … ::overlay-end   blocks a request put in place
//   ::overlay{req=… kind=old} … ::overlay-end   blocks a request removes
//   :overlay[…]{req=…}                         text a request put in a line
// They are leaf and text directives, so they nest in any container a page
// has, and a later request's anchors in an earlier one's text stay anchors.
// With places, each marker names its slot too (slot=…), and a change keeps
// the text it replaces, before the new, marked as the old text:
//   ::overlay{req=… slot=… kind=was} … ::overlay-end   blocks a change replaces
//   :overlay[…]{req=… slot=… kind=was}                text a change replaces
import fs from 'node:fs'
import path from 'node:path'
import { identity, pointAt, sub } from '../lib/places.js'
import { SKIP, parsePage, walk } from '../lib/tree.js'
import { REQUESTS, findAnchors, goesRound, model } from './model.js'

// overlay returns the pages of the repository at root with the requests ids
// names ([id], or 'all' for All requests) applied:
//   pages: Map<page, text>, the text applied, by its path under
//     metafore/books/ (the new pages in, the removed pages out);
//   marked: Map<page, text>, the same with the markers above;
//   files: Map<path, file>, the new files that aren't pages, by their path
//     under metafore/books/, to their file on disk;
//   applied: [id], in the order applied;
//   left: [{req, reason, with?: [id]}], the requests left out, reason being
//     'unknown' (no such request), 'broken' (its request.yml can't be read),
//     'errors' (it has format errors), 'conflict' (with the requests it's in
//     conflict with), 'not-after' (with the requests whose slot text holds
//     its anchors, not in its after: Overlay can't order the two), 'after'
//     (with the left-out requests in its after), or 'cycle' (its after goes
//     round);
//   changes: Map<id, {changed: [page], added: [page], removed: [{page,
//     text}]}>, for each request applied, the pages (and nav files) whose
//     text it changed, the new pages it put in, and the pages it removed,
//     with their marked text when it removed them;
//   requests: model()'s requests, for their titles;
//   places: with options.places, Map<page, map>, where each page's marked
//     text comes from (lib/places.js), for render()'s places.
// Naming a request names the requests in its after too.
export function overlay (root, ids, options = {}) {
  const m = model(root)
  const left = []
  const leave = (req, reason, more) => left.push({ req, reason, ...more })

  const seen = new Set()
  const chosen = new Set()
  const choose = (id) => {
    if (seen.has(id)) return
    seen.add(id)
    if (m.broken.has(id)) return leave(id, 'broken')
    if (!m.requests.has(id)) return leave(id, 'unknown')
    chosen.add(id)
    // An after entry that has landed isn't there, and isn't chosen.
    for (const a of m.requests.get(id).after) if (m.requests.has(a) || m.broken.has(a)) choose(a)
  }
  for (const id of ids === 'all' ? [...m.requests.keys(), ...m.broken] : ids) choose(id)

  const out = new Set(left.map((l) => l.req))
  for (const id of [...chosen].sort()) {
    const state = m.states.get(id)
    if (state.errors) leave(id, 'errors')
    else if (state.conflicts.length) leave(id, 'conflict', { with: state.conflicts })
    else if (state.notAfter.length) leave(id, 'not-after', { with: state.notAfter })
    else continue
    out.add(id)
  }
  // A request after one left out is left out, and so on.
  for (let more = true; more;) {
    more = false
    for (const id of [...chosen].sort()) {
      if (out.has(id)) continue
      const after = m.requests.get(id).after.filter((a) => out.has(a))
      if (!after.length) continue
      leave(id, 'after', { with: after })
      out.add(id)
      more = true
    }
  }

  const order = sort([...chosen].filter((id) => !out.has(id)), (id) => m.requests.get(id).after)
  for (const id of order.cycle) {
    const after = m.requests.get(id).after.filter((a) => order.cycle.includes(a))
    if (goesRound(id, (a) => m.requests.get(a).after.filter((b) => order.cycle.includes(b)))) leave(id, 'cycle')
    else leave(id, 'after', { with: after })
  }

  const marked = new Map(m.pages)
  const places = options.places ? new Map([...m.pages].map(([p, text]) => [p, identity(text)])) : undefined
  const files = new Map()
  const changes = new Map()
  for (const id of order.sorted) {
    const r = m.requests.get(id)
    const changed = new Set()
    const added = new Set()
    const removed = []
    for (const [page, text] of marked) {
      if (!text.includes(id)) continue
      const placed = place(text, r, places?.get(page))
      if (placed !== text) changed.add(page)
      marked.set(page, placed)
    }
    for (const p of r.files) {
      const file = path.join(root, REQUESTS, id, ...p.split('/'))
      if (!p.endsWith('.md')) files.set(p, file)
      else {
        ;(marked.has(p) ? changed : added).add(p)
        marked.set(p, fs.readFileSync(file, 'utf8'))
        places?.set(p, identity(marked.get(p)))
      }
    }
    for (const p of r.removes.keys()) {
      if (!marked.has(p)) continue
      removed.push({ page: p, text: marked.get(p) })
      marked.delete(p)
      places?.delete(p)
      changed.delete(p)
      added.delete(p)
    }
    changes.set(id, { changed: [...changed].sort(), added: [...added].sort(), removed: removed.sort((x, y) => x.page < y.page ? -1 : 1) })
  }
  const pages = new Map([...marked].map(([p, text]) => [p, unmark(text)]))
  return { pages, marked, files, applied: order.sorted, left, changes, requests: m.requests, ...(places && { places }) }
}

// sort returns ids in an order where each comes after the ones before(id)
// names among them, else by id; those it can't order, as their befores go
// round, are its cycle.
function sort (ids, before) {
  const sorted = []
  const todo = new Set(ids.sort())
  for (let more = true; more;) {
    more = false
    for (const id of todo) {
      if (before(id).some((b) => todo.has(b))) continue
      sorted.push(id)
      todo.delete(id)
      more = true
      break
    }
  }
  return { sorted, cycle: [...todo] }
}

// place returns text with request r's anchors replaced, marked: a change's
// or an insert's by its slot's text, and a delete's by what it encloses,
// marked as removed. Given map, text's places (lib/places.js), it marks
// places' way, and updates map to the text it returns.
export function place (text, r, map) {
  const anchors = findAnchors(text).anchors.filter((a) => a.req === r.id).sort((x, y) => y.start - x.start)
  for (const a of anchors) {
    const slot = r.slots.get(a.id)
    const lead = text.slice(text.lastIndexOf('\n', a.start - 1) + 1, a.start)
    // The prefix of the anchor's container (a list item, a quote) for each
    // line after the first.
    const prefix = /^[\s>*+\-\d.)]*$/.test(lead) ? lead.replace(/[^\s>]/g, ' ') : ''
    // by is the anchor's replacement, and runs its places: put adds markers,
    // or, with from, the slot's text from there (null: a line's prefix), and
    // keep the text from x to y as it is. A marker stands where the anchor
    // was, so a block that starts or ends with one starts or ends there: the
    // markers at the end at the anchor's end, the others at its start.
    const src = `s:${r.id}/${a.id}`
    let by = ''
    const runs = []
    const put = (s, from, n = s.length) => {
      by += s
      if (!map || !s) return
      if (from === undefined) runs.push({ len: s.length, marker: true })
      else runs.push({ len: s.length, src: from === null ? null : src, from: from ?? 0, n })
    }
    const keep = (x, y) => {
      by += text.slice(x, y)
      if (map) runs.push(...sub(map, x, y))
    }
    const attrs = `req=${quote(r.id)}${map ? ` slot=${quote(a.id)}` : ''}`
    const slotText = (slot.text ?? '').replace(/\s+$/, '')
    // With map, a change keeps what it encloses, as the old text.
    const was = map && a.kind === 'change'
    if (a.form === 'inline') {
      if (was) {
        put(':overlay[')
        if (a.inner) keep(a.inner.start, a.inner.end)
        put(`]{${attrs} kind=was}`)
      }
      inline(slotText, attrs, put)
    } else {
      if (a.kind === 'delete' || was) {
        // The enclosed blocks keep their place and their indentation.
        const source = text.slice(a.start, a.end)
        const open = source.indexOf('\n')
        const close = /\n[ \t>]*:{3,}[ \t]*$/.exec(source)
        put(`::overlay{${attrs} kind=${was ? 'was' : 'old'}}`)
        if (open >= 0) keep(a.start + open, close ? a.start + close.index : a.end)
        put(`\n${prefix}::overlay-end`)
        if (was) put(`\n${prefix}`)
      }
      if (a.kind !== 'delete') {
        // A blank line ends the slot text's last block (raw HTML runs to one)
        // before the end marker.
        put(`::overlay{${attrs} kind=new}\n${prefix}`)
        let at = 0
        for (const [i, l] of slotText.split('\n').entries()) {
          if (i) {
            put('\n', at - 1)
            put(l ? prefix : prefix.trimEnd(), null)
          }
          put(l, at)
          at += l.length + 1
        }
        put(`\n${prefix.trimEnd()}\n${prefix}::overlay-end`)
      }
    }
    if (map) {
      const [start, end] = [pointAt(map, a.start, 'start'), pointAt(map, a.end, 'end')]
      let last = runs.length
      while (last > 0 && runs[last - 1].marker) last--
      runs.forEach((run, i) => {
        if (run.marker) runs[i] = { len: run.len, ...(i < last ? start : end), n: 0 }
      })
      map.splice(0, map.length, ...sub(map, 0, a.start), ...runs, ...sub(map, a.end, text.length))
    }
    text = text.slice(0, a.start) + by + text.slice(a.end)
  }
  return text
}

// quote returns a directive's attribute value, quoted unless it needs not be.
const quote = (v) => /^[\w.-]+$/.test(v) ? v : `"${v.replace(/"/g, '&quot;')}"`

// inline puts text, put in a line by a request (attrs naming it), marked, with
// put(s, from?, n?) as place's: as one :overlay[…]{attrs}, with label's
// escapes, or, when the brackets of a code span, an autolink or a CDATA
// section can't be balanced in one label, as one around each stretch between
// those that hold a bracket, which stay outside, unmarked, with the link or
// image they are in.
function inline (text, attrs, put) {
  const mark = (from, to) => {
    if (from === to) return
    put(':overlay[')
    for (const [s, at, n] of label(text.slice(from, to))) put(s, from + at, n)
    put(`]{${attrs}}`)
  }
  if (label(text) !== undefined) return mark(0, text.length)
  const links = []
  let at = 0
  for (let [start, end] of rawSpans(text, [], links)) {
    if (start < at || !/[[\]]/.test(text.slice(start, end))) continue
    for (const l of links) {
      if (l.start <= start && end <= l.end) [start, end] = [Math.min(start, l.start), Math.max(end, l.end)]
    }
    mark(at, start)
    put(text.slice(start, end), start)
    at = end
  }
  mark(at, text.length)
}

// label returns text fit for a directive's label, whose end is the first ]
// that no [ before it partners, counting every bracket that no backslash
// escapes, in a code span too, and one in raw HTML only against one in the
// same raw HTML, as remark reads neither as a link's, and a link's or an
// image's [ only against its ], as remark does: a bracket with no partner,
// and a trailing backslash, written as a character reference (&#91; &#93;
// &#92;), which unmark turns back; undefined when a bracket with no partner
// is in a code span, where an escape would show, or in an autolink or a
// CDATA section, which don't read a character reference. It returns the label
// in pieces, [s, at, n?]: s stands for the text at offset at (n characters
// of it, for a character reference).
function label (text) {
  const html = []
  const links = []
  const spans = rawSpans(text, html, links)
  const opens = new Set(links.map((l) => l.open))
  const closes = new Set(links.map((l) => l.close))
  const refs = new Set()
  const open = []
  // tag holds the [ open in the raw HTML at i.
  let tag = []
  const close = () => {
    for (const o of tag) refs.add(o.i)
    tag = []
  }
  for (let i = 0, s = 0, h = 0; i < text.length; i++) {
    while (s < spans.length && spans[s][1] <= i) s++
    while (h < html.length && html[h][1] <= i) {
      h++
      close()
    }
    const code = s < spans.length && spans[s][0] <= i
    const brackets = h < html.length && html[h][0] <= i ? tag : open
    if (text[i] === '\\') {
      if (i === text.length - 1) refs.add(i)
      else if ('[]\\'.includes(text[i + 1])) i++
    } else if (text[i] === '[') brackets.push({ i, code, link: opens.has(i) })
    else if (closes.has(i)) {
      // The brackets still open in the link's text have no partner.
      for (let o = open.pop(); !o.link; o = open.pop()) {
        if (o.code) return undefined
        refs.add(o.i)
      }
    } else if (text[i] === ']') {
      if (brackets.length && !brackets.at(-1).link) brackets.pop()
      else if (code) return undefined
      else refs.add(i)
    }
  }
  close()
  for (const o of open) {
    if (o.code) return undefined
    refs.add(o.i)
  }
  const pieces = []
  let at = 0
  for (const i of [...refs].sort((x, y) => x - y)) {
    if (i > at) pieces.push([text.slice(at, i), at])
    pieces.push([`&#${text.charCodeAt(i)};`, i, 1])
    at = i + 1
  }
  if (at < text.length) pieces.push([text.slice(at), at])
  return pieces
}

// An autolink, <scheme:…>, at a position (sticky).
const AUTOLINK = /<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>\x00-\x1f]*>/y

// rawSpans returns the [start, end) of each code span, backticks and all,
// each autolink, its <> and all, and each CDATA section, in text: those that
// read a bracket or a character reference as it is. It reads an inline link's brackets as
// remark does, so a <…> that is a link's destination is no autolink: a [ in
// a code span, an autolink, raw HTML or a link's destination or title opens
// nothing, and a link makes the [ before it open no link (an image's ![
// still can). It can't see a page's link definitions: a [b] that is a
// reference link leaves the [ before it open. Given an array html, it puts
// the [start, end) of each other raw HTML in it; given an array links, each
// inline link and image, {start, end, open, close}: its [start, end), from
// its ! or [, and the offsets of its [ and ].
function rawSpans (text, html = [], links = []) {
  const spans = []
  // open holds the [ no ] has closed yet, each {image, active, i}: i is the
  // offset of its ! or [.
  const open = []
  for (let i = 0; i < text.length; i++) {
    AUTOLINK.lastIndex = i
    HTML.lastIndex = i
    if (text[i] === '\\') i++
    else if (text[i] === '[' || (text[i] === '!' && text[i + 1] === '[')) {
      open.push({ image: text[i] === '!', active: true, i })
      if (text[i] === '!') i++
    } else if (text[i] === ']' && open.length) {
      const o = open.pop()
      const end = o.active && text[i + 1] === '(' ? linkEnd(text, i + 1) : -1
      if (end < 0) continue
      links.push({ start: o.i, end, open: o.i + (o.image ? 1 : 0), close: i })
      if (!o.image) for (const b of open) if (!b.image) b.active = false
      i = end - 1
    } else if (text[i] === '<' && AUTOLINK.test(text)) {
      spans.push([i, AUTOLINK.lastIndex])
      i = AUTOLINK.lastIndex - 1
    } else if (text[i] === '<' && HTML.test(text)) {
      if (text.startsWith('<![CDATA[', i)) spans.push([i, HTML.lastIndex])
      else html.push([i, HTML.lastIndex])
      i = HTML.lastIndex - 1
    } else if (text[i] === '`') {
      let n = 1
      while (text[i + n] === '`') n++
      const close = new RegExp(`(?<!\`)\`{${n}}(?!\`)`, 'g')
      close.lastIndex = i + n
      const m = close.exec(text)
      if (m) {
        spans.push([i, m.index + n])
        i = m.index + n - 1
      } else i += n - 1
    }
  }
  return spans
}

// Inline raw HTML at a position (sticky): an open or closing tag, a comment,
// a processing instruction, a declaration or a CDATA section.
const ATTR = String.raw`\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>\x60]+|'[^']*'|"[^"]*"))?`
const HTML = new RegExp(String.raw`<(?:[A-Za-z][A-Za-z0-9-]*(?:${ATTR})*\s*\/?>|\/[A-Za-z][A-Za-z0-9-]*\s*>|!---?>|!--[^]*?-->|\?[^]*?\?>|![A-Za-z][^>]*>|!\[CDATA\[[^]*?\]\]>)`, 'y')

// A link's destination in <>, or not, and its title, at a position (sticky).
const BRACKETED = /<(?:[^<>\n\\]|\\.)*>/y
const TITLE = /"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|\((?:[^()\\]|\\[^])*\)/y
const SPACE = /[ \t]*\n?[ \t]*/y

// linkEnd returns the end of the (destination "title") of an inline link
// whose ( is at text[i], or -1 when text has none there.
function linkEnd (text, i) {
  const at = (re, j) => {
    re.lastIndex = j
    return re.test(text) ? re.lastIndex : -1
  }
  let j = at(SPACE, i + 1)
  if (text[j] === '<') {
    j = at(BRACKETED, j)
    if (j < 0) return -1
  } else {
    // A destination not in <> holds no space or control character, and its
    // parentheses balance.
    let depth = 0
    for (; j < text.length; j++) {
      if (text[j] === '\\' && j + 1 < text.length) j++
      else if (text[j] === '(') depth++
      else if (text[j] === ')' && depth) depth--
      else if (text[j] === ')' || text[j] <= ' ' || text[j] === '\x7f') break
    }
    if (depth) return -1
  }
  const gap = at(SPACE, j)
  if (gap > j && at(TITLE, gap) >= 0) j = at(SPACE, TITLE.lastIndex)
  else j = gap
  return text[j] === ')' ? j + 1 : -1
}

// unmark returns marked text without its markers: the blocks marked removed
// and the text a change replaces go, and the text marked new stays, with the
// character references label writes (&#91; &#93; &#92;) turned back: in its
// text, a link's or an image's destination and title, and inline HTML.
export function unmark (text) {
  if (!text.includes(':overlay')) return text
  const cuts = []
  const refs = new Map()
  const open = []
  walk(parsePage(text), (node) => {
    const { start, end } = node.position ?? {}
    if (node.type === 'textDirective' && node.name === 'overlay') {
      if (node.attributes?.kind === 'was') {
        cuts.push([start.offset, end.offset])
        return SKIP
      }
      const kids = node.children.filter((c) => c.position)
      if (!kids.length) cuts.push([start.offset, end.offset])
      else cuts.push([start.offset, kids[0].position.start.offset], [kids.at(-1).position.end.offset, end.offset])
      const decode = (from, to) => {
        for (const m of text.slice(from, to).matchAll(/&#(9[123]);/g)) refs.set(from + m.index, m)
      }
      walk(node, (t) => {
        if (!t.position) return
        if (t.type === 'text' || t.type === 'html') decode(t.position.start.offset, t.position.end.offset)
        // After the text in its brackets, its destination and title.
        else if (t.type === 'link' || t.type === 'image') decode(t.children?.at(-1)?.position?.end.offset ?? t.position.start.offset, t.position.end.offset)
      })
    } else if (node.type === 'leafDirective' && node.name === 'overlay') {
      open.push({ start: start.offset, end: end.offset, kind: node.attributes?.kind })
    } else if (node.type === 'leafDirective' && node.name === 'overlay-end') {
      const o = open.pop()
      if (o?.kind === 'old') cuts.push([o.start, end.offset])
      // The line break and prefix place puts before the new text go too.
      else if (o?.kind === 'was') cuts.push([o.start, end.offset + /^(\n[ \t>]*)?/.exec(text.slice(end.offset))[0].length])
      else {
        if (o) cuts.push([o.start, o.end])
        // The blank line place puts before the end marker goes with it.
        const line = text.lastIndexOf('\n', start.offset - 1)
        const blank = text.lastIndexOf('\n', line - 1)
        const lead = text.slice(line + 1, start.offset)
        const from = line > 0 && text.slice(blank + 1, line) === lead.trimEnd() ? blank : start.offset
        cuts.push([from, end.offset])
      }
    }
  })
  for (const [at, m] of refs) cuts.push([at, at + m[0].length, String.fromCharCode(Number(m[1]))])
  cuts.sort((x, y) => x[0] - y[0])
  let out = ''
  let at = 0
  for (const [from, to, put = ''] of cuts) {
    if (from > at) out += text.slice(at, from)
    if (from >= at) out += put
    at = Math.max(at, to)
  }
  return out + text.slice(at)
}
