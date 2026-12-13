---
summary: Root map of protophor's architecture book—start here, route from here.
read_when: You need information from protophor's docs. Always start here; open only the rows that match your task.
owns: routing for all of protophor's docs
prereqs: none
tier: index
updated: 2026-12-13
---
# Documentation index

This is a **map, not a manual**. Find the row whose "Read when" matches your task,
open only that doc, and stop when you have enough.

| Doc | Read when |
| --- | --- |
| [](protophor-plugin.md) | You are changing what the protophor plugin holds, releasing it, adding protophor to a role or to a repository, writing or reading protophor.yml, or a studio has no protophor command or skill. |
| [](markdown-books.md) | You are writing or converting a page of a Markdown book, setting up a repository's Markdown book, adding a page, an area or an image to a book, marking content team-only or a goal change, or changing what the book build accepts. Or you are running the docs-audit checker on the architecture book. |
| [](book-build.md) | You are changing how a book page renders, adding a Markdown extension or a layout, the book build fails on a page, the spec board's preview differs from the site, or you are converting a page from AsciiDoc. |
| [](manual-diagrams.md) | You are drawing a diagram in a book, a build fails on a mermaid block, you are bumping mmdc, puppeteer or the pinned Chrome, or a books build can't find a headless Chrome. |
| [](metafore-requests.md) | You are writing or reviewing a request, running `protophor request` (apply, remove, check, overlay), writing a request command (apply, remove, check, overlay) or the view's checklist, calling requests/model.js, or a request is reported in conflict, stale, after-blocked or with a slot with no anchor. |
| [](metafore-map.md) | You are drawing or changing metafore/map.yml, a check reports bad-map, map-empty-district or map-uncovered-page, you are calling readMap or pageLabel, or you are reading or changing map.json, requests.json or a catalog.json page's label. |
| [](manual-specboard.md) | You are writing a request with someone on the spec whiteboard, running or exposing it, its request picker, page tree or rendered page misbehave, what a person points at on the board doesn't reach the session, or you are changing src/specboard/. |
| [](manual-specboard-coediting.md) | Two editors of a whiteboard slot or new page disagree, an edit is lost or shows twice, the session's file edits don't show in the editors, or you are changing src/specboard/src/cosync.js or the editor's sync. |
| [](manual-specboard-marks.md) | A whiteboard change lands in the wrong place, is refused, or its slot goes stale, a page the request adds or removes looks wrong, the request's `after` or its flags and Request tab look wrong, or you are changing how src/specboard/ places anchors and writes `request.yml`. |
| [](manual-specboard-check.md) | Check on a whiteboard request lists a finding at the wrong line or slot, misses one the gate fails on, or fails to run, or you are changing src/specboard/src/check.js or the screen's findings. |
| [](manual-specboard-checkpoints.md) | A whiteboard request didn't commit or push, a checkpoint failed or credited the wrong person, a person says a request is ready to propose, or you are tidying a request's commits. |
