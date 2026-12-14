---
summary: Mermaid diagrams in the books—`mermaid` fences with `alt="…"` rendered at build time to SVG image files by the book build's src/bookbuild/plugins/diagrams.js with mmdc and headless Chrome (the pinned chrome-headless-shell that protophor's test workflow fetches), cached in src/build/diagrams/, and dropped from the customer manual when internal.
read_when: You are drawing a diagram in a book, a build fails on a mermaid block, you are bumping mmdc, puppeteer or the pinned Chrome, or a books build can't find a headless Chrome.
owns: how the books use src/bookbuild/plugins/diagrams.js, the mmdc and puppeteer pins and src/.puppeteerrc.cjs, the Chrome pin in protophor's workflows, and the diagram cache (src/build/diagrams)
prereqs: cove's manual.md for the manual, its builds and marking content internal
tier: leaf
updated: 2026-12-13
---
# Diagrams in the books

A diagram in any book is Mermaid source in its page.
The build renders it to an SVG image file,
so the page never carries inline SVG:
Jam's content security policy for `/app/manual/` blocks inline styles,
and Mermaid styles its SVG with one.

````markdown
```mermaid alt="A pull request passes the gate, then the review, then merges"
graph LR
  PR --> gate --> review --> merge
```
````

* **`alt` is required.**
It becomes the image's alt text and the SVG's `<title>`.
A diagram inside a `:::internal` container is an internal diagram.
* **Failures fail the build**,
naming the page and the line of the fence:
a fence with no `alt`,
and a diagram that `mmdc` can't render (its error follows).
* **How**: the book build's `diagrams.js` plugin ([](book-build.md)), in every build, the customer one too.
It runs `mmdc` (`@mermaid-js/mermaid-cli`, pinned with `puppeteer` in `src/package.json`)
and adds the SVG beside the page as the image `_diagrams/<hash>.svg`.
With no headless Chrome and the option `missing_browser: note`, as the spec board sets it,
each diagram shows its source with the note `Diagram not drawn: no headless Chrome`,
and the build logs one warning.
`src/.puppeteerrc.cjs` keeps `npm ci` from downloading a browser.
* **Chrome**: `mmdc` runs with `$JAM_BROWSER`,
else the kit's `/opt/chrome-headless-shell/chrome-headless-shell`.
A missing Chrome fails the build only when it has a diagram to render.
Protophor's test workflow, `.github/workflows/test.yml`, fetches a pinned, sha256-verified chrome-headless-shell (Chrome for Testing)
into `/opt/chrome-headless-shell/`:
its `headless Chrome` step's `VERSION` and `SHA256` are the pin; bump them with `puppeteer`'s in `src/package.json`.
The site workflow, `.github/workflows/site.yml`, fetches none, as protophor's book has no diagram yet:
the book's first diagram adds the same step to it.
A repository that builds its books with a pinned copy of `src/` fetches its own Chrome, as cove's `scripts/manual-browser.sh` does.
* **Cache**: renders are kept in `src/build/diagrams/` (git-ignored),
keyed by the source and `mmdc`'s version,
so an unchanged diagram never starts Chrome.
No rendered diagram is committed: the source in the page is the only copy.
* **Tests**: the book build's tests (`src/bookbuild/test/diagrams.test.js`) render diagrams with a stub `mmdc`;
the spec board's `site` test (`src/specboard/test/cli.test.js`) renders one with the real `mmdc` and the kit's Chrome,
and asserts that it is drawn as an image, not the note: in the test workflow, and wherever that Chrome is.
