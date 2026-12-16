---
summary: "How the spec whiteboard renders the open page (src/specboard/): each open request's catalog of both books with the request applied and how it updates, the render with the book build's `render` and its `places`, the changes marked as `<ins>` and `<del>`, the repaint that keeps the selection or holds while text is selected, unresolved links, Mermaid diagrams, and what the page shows when the book build or a `book.yml` doesn't load."
read_when: The whiteboard's rendered page shows the wrong text, marks a change wrong, doesn't repaint or loses the selection, holds a repaint it shouldn't, a link or diagram on it doesn't render, or you are changing how src/specboard/ loads a request's catalog or renders and paints a page.
owns: the whiteboard's catalog of a request, its render of the open page, the screen's painting of it (marks, the held repaint and the selection put back), and the page's diagrams and unresolved links. Does NOT own the rest of the screen (manual-specboard.md), placing changes (manual-specboard-marks.md), the book build's catalog, overlay and `render` (book-build.md), or diagrams in the books (manual-diagrams.md).
prereqs: manual-specboard.md for the screen; book-build.md for the catalog and rendering a page
tier: leaf
updated: 2026-12-16
---
# Spec whiteboard: the rendered page

How the whiteboard renders the **Page** in the middle of the screen ([The screen](manual-specboard.md#the-screen)).

## The catalog

At start, the server loads each open request's catalog of both books with the book build ([The catalog](book-build.md#the-catalog)):
pages, nav, images, and attachments, from the request's worktree,
with the request and the requests in its `after` applied, as `overlay(root, [<id>])` applies them ([Applying requests](book-build.md#applying-requests)),
so links and images, the request's new ones included, resolve as the build with the request applied resolves them.
The server updates the catalog when a page, slot, image or attachment is added, removed or renamed,
by **New page**, **Remove**, a change, a dropped image, or on disk,
so a link to a new page resolves at once.
An update reads again only the books whose files or pages changed.
It tells a file's change from its own links to the file by the file's size, modification time and inode,
so its links don't start another update, and a file replaced by a rename still does.
A click renders from the catalog as the last update read it, without waiting for one under way,
and the page renders again when that update ends.
The server keeps a request's renders until its catalog changes, so a page shown again comes at once.

## The render

The server renders the open page with the request applied and marked,
with the book build's `render`, the function and plugins the site uses ([Rendering a page](book-build.md#rendering-a-page)),
with its `places` option, so each rendered block and text says where its text comes from:
the page's own text, or a slot's ([Rendering a page](book-build.md#rendering-a-page)).
That is how a click, the caret, or a selection on the page becomes a place in a page or a slot.
The build with the request applied marks a change as the old text, in a `<del>`, and the new, in an `<ins>`, both with the slot's place.
The screen pairs them by that place: it hides the `<del>`, shows the `<ins>` in orange,
and shows the `<del>`'s text in the `<ins>`'s tooltip.
An `<ins>` with no `<del>` of its slot is an insert, and a `<del>` with no `<ins>` a delete.
Another open request's anchors on the page, of a request not in this one's `after`, render as the as-is text, with that request's id in the gutter.

## Repainting

On each edit, anyone's, to a slot on the page, the server renders the page again.
The screen shows it in the books' own style sheet, `src/bookbuild/ui/book.css`.
It paints a render only when it differs from what the page shows,
and then puts back the person's selection or caret by its places,
each moved past an edit to its text since:
an end inside the edited text moves to the edit's start, and a caret past the end of shortened text goes to its end.
While the person has text selected on the page, a render that would paint the page differently waits until they clear it,
and the line under the page says the page changed;
one that paints it the same, after an edit to another page, say, leaves it as it is and says nothing.
That holds for every render but those after the person's own **Delete**, **Drop**,
or **Save** in the dialog that **+** and **Enter** open, which places the change,
and not while focus is in the panel: then each edit, theirs or anyone's, shows at once.

## Links and diagrams

A link that names no page or section shows red, and the line under the page counts them.
A `mermaid` fence shows its source until typing pauses for 2 s;
then the book build's `diagrams.js` renders it with headless Chrome and, run from source, the books' `mmdc` (`src/node_modules`; the plugin: [](protophor-plugin.md)),
in a worker thread, caching in the repository's `.protophor/diagrams/`, as `protophor build` and `protophor site` do.
A link on the page to another page opens that page, and one to a place on the page scrolls there.

## When it doesn't render

A request that `overlay` leaves out, because it has format errors or is in conflict, renders its pages as-is,
and the page says why before its title.
`protophor board` installs `src/`'s packages when they are missing;
without them, the page lacks its diagrams, and says so.
When the book build doesn't load, pages don't render, and the server logs why once.
After fixing it, restart the whiteboard: Node keeps a module that failed to load, so the server can't load it again.
A page of a book whose `book.yml` doesn't parse doesn't render either: the page names `book.yml` and the error,
and the server logs it once, and again only when it changes.
