---
summary: "The spec whiteboard (`src/specboard/`, `protophor board`): a server the editor session runs in its studio and exposes as a preview, where a person and the session write a request on `main` together: running it, the request picker and the `manual/request-<id>` branches and worktrees, the screen (its URL, the page tree's Pages and Files views and folding, the rendered page, the change panel, the side tabs), and the `jam-point` messages it posts when the status page frames it; the rendered page, changes and slots, Check, co-editing and checkpoints have pages of their own."
read_when: You are writing a request with someone on the spec whiteboard, running or exposing it, its request picker or page tree misbehave, what a person points at on the board doesn't reach the session, or you are changing src/specboard/.
owns: src/specboard/ and `protophor board`, the whiteboard's requests (`new`, `open`, Close, the `manual/request-<id>` branches and `.specboard/worktrees/`), its screen, and the `jam-point` message. Does NOT own the rendered page (manual-specboard-render.md), anchors, slots, New page and Remove (manual-specboard-marks.md), Check (manual-specboard-check.md), co-editing (manual-specboard-coediting.md), checkpoints and proposing (manual-specboard-checkpoints.md), the `protophor` plugin and `protophor.yml` (protophor-plugin.md), the request format (metafore-requests.md), the book build (book-build.md), the status page's Board view (usage/jam/status-page.md), or previews (usage/jam/previews.md).
prereqs: metafore-requests.md for what a request is; usage/jam/previews.md for exposing a port
tier: leaf
updated: 2026-12-15
---
# The spec whiteboard

A **spec whiteboard** is where a person and the editor session write a request together:
a change to the books that hasn't landed yet ([](metafore-requests.md)).
It shows both books' pages as they are on `main`, with the anchors of every open request,
each page rendered as the book renders it with the request applied and its changes marked,
where both of them place changes and type a change's text at once.
It works on Markdown books in `metafore/books/` ([](markdown-books.md)) and requests in `metafore/requests/`,
so a repository without them can't use it.
It is a Node server, built from `src/specboard/` into the `protophor` command of the `protophor` plugin ([](protophor-plugin.md)); it runs in the editor's studio and is opened as a studio preview,
on its own or framed in the **Board** view of the project's status page, beside the agent chats.
There, what a person points at on the board, a page, a change, or a selection, goes with each message they send the session ([In the status page](#in-the-status-page)).

## Running it

`protophor board serve [--port 4410] [--session <name>]` installs its pinned packages (its own `package.json`, so the books' build never installs them)
and serves every open request on `127.0.0.1:4410`.
The whiteboard posts to no conversation.
The session runs it with `keep_start` and calls `expose(4410, "specboard")` ([previews](https://aethons-tools-jam.pages.dev/architecture/next/usage/jam/previews.html)),
so whoever has the `preview` right on the studio can open it.
`--session` is the session's name, which the whiteboard credits with the edits it finds on disk (default `session`).
The proxy's `X-Jam-User` header names the viewer:
the whiteboard shows it at the top and on their cursor;
with no header, the viewer is `unknown`.
The server listens on loopback only, so outside the studio it is reached only through the preview.
On SIGINT, SIGTERM or SIGHUP (Ctrl-C, `keep_stop`, or its terminal closing), it writes what the editors typed, then exits 0.

The board is for editing only: a person tells the session in the conversation when the request is ready to propose.
`npm test` in `src/specboard/` runs its tests.

## Requests

The whiteboard works on one request per branch, `manual/request-<id>`,
in a worktree under `.specboard/worktrees/<id>/`.
**New request**, in the request picker, asks for the request's id, a title, and a changelog line ([request.yml](metafore-requests.md#requestyml)).
The id is the request's parent issue, such as `COV-700` (`[A-Za-z0-9_-]`).
The server fetches `origin/main`, adds the worktree on a new branch from it,
writes `metafore/requests/<id>/request.yml` with the title, the changelog line, and no slots,
and opens it.
The session does the same with `protophor board new <id> --title <title> --changelog <line>`,
which works whether the server runs or not.

**Open**, in the picker, lists the requests on `origin/main` and the `manual/request-*` branches on `origin`,
and `protophor board open <id>` opens one as the session.
A request whose branch exists opens from it:
the local branch, caught up with `origin` when it is only behind, or else the branch on `origin`.
A request on `main` with no branch opens on a new branch from `origin/main`,
so a request that has merged can change again before it's built.
When a request opens, the server merges `origin/main` into its branch;
when that conflicts, it opens nothing, and says which files to merge by hand.
**New request** refuses an id that is already a request, on `main` or on a branch.
**Close** removes the worktree but keeps the branch;
it asks first when the worktree has edits not committed yet.
When the server starts, it adds back the worktree of each open request that lost it.

## The screen

The screen follows [the whiteboard prototype](attachments/specboard-prototype.html).
Its URL names the open request and page, `?request=<id>&page=<file>`:
a reload or a shared link opens them, and the first request when it names none that is open;
opening a page or another request adds a history entry, so **Back** and **Forward** move between them.
It also keeps the page tree's view, `view=files` for **Files**, and `tree=folded` when the tree is folded:
`?request=<id>&page=<file>&view=files&tree=folded`.
Changing the view or folding the tree replaces the URL's history entry rather than adding one,
and **Back** and **Forward** leave the view and the fold as they are.

![The whiteboard with a request open: the pages, the page rendered with the request applied, and a change's panel](images/specboard-request.png)

* **Request**, across the top: the request picker, the open request's title and changelog line, which anyone can edit,
and its `after` list, which the server keeps ([](manual-specboard-marks.md)).
The bar also shows the last checkpoint, or when the next one is due,
and whether the request has changes not committed or commits not pushed,
and **Check**.
When a checkpoint fails, it says so; hover for why, such as a merge to do by hand.
* **Pages**, on the left, in one of two views, picked at its top:
**Pages**, the default, has both books' trees in nav order, as the book build's catalog has the pages and nav ([The catalog](book-build.md#the-catalog)),
with the request applied,
under the headings in its `nav.md` files,
then the pages no nav lists,
each page indented by its nav depth and labelled as the book's nav shows it:
the nav entry's text, else the page's title, else its filename;
with its path in the book as the tooltip.
The tree stays where it is scrolled to: opening a page only marks it, and the tree is built again only when its pages change.
Another request's tree opens at its top.
A book that doesn't load shows why under its title, with no pages: a `book.yml` that doesn't parse, say.
**Files** has the same pages by their file in the books, `metafore/books/<book>/…`, under their folder, both sorted by name.
A page a request adds is in its place there, at the path the request puts it at when it's applied,
though its file is under `metafore/requests/<id>/…` until then: its tooltip names that file.
`«` at the top folds the tree to a narrow strip, and `»` opens it again; the open page stays as it is.
A page the request adds is flagged `+`, a page the request changes `●`,
and the pages it removes are listed, struck through, under **Removed** at the end of their book.
**New page** and **Remove** change the request's pages ([Pages](manual-specboard-marks.md#pages)).
* **Page**, in the middle: the open page rendered with the request applied ([](manual-specboard-render.md)),
which is where the request is edited.
The page shows the request's text, colored by kind:
text a change puts in place of other text is orange, and hovering over it shows the text it replaces;
text the request inserts is green;
and text it deletes stays, struck through in red.
Clicking on the page puts a caret there, as in a text editor, so `+` has a place to insert;
typing doesn't change the page.
The gutter beside each change shows its request's id:
this request's in its color, and another open request's in grey.
Clicking a change opens its panel,
and keys on the page place a change: `+` inserts, **Enter** changes the selection, and **Delete** or **Backspace** deletes it
([Editing on the page](manual-specboard-marks.md#editing-on-the-page)).
Everyone's selection shows under their name ([Co-editing](manual-specboard-coediting.md)),
and Check's findings ([](manual-specboard-check.md)) show in the gutter.
The page's bar shows its file in the repository, `metafore/requests/<id>/…` for a page the request adds, who else has it open, and has **Source**, on a page the request adds.
* **Panel**, floating beside the change it opens from:
the original text, read-only, and the current text, the slot's, in a Markdown editor that everyone types in at once;
the change's request and slot; and **Drop**, which removes the change.
The page renders the slot's text as it's typed.
* **Side**, on the right: Check's findings,
and tabs for **Request** (the pages the request changes, adds and removes, each a link to its page)
and for each prototype (an `.html` file) in the `attachments/` folder beside the open page, served as is.

Dropping or pasting an image on the panel's editor saves it in the `images/` folder beside the page, in the request's directory
(a lower-case name, with `-2` added when the name is taken),
and inserts a `![](images/<name>)` line after the line it landed on.

## In the status page

The project's status page frames the board in its **Board** view, from the preview that the session exposes as `specboard`
([Board](https://aethons-tools-jam.pages.dev/architecture/next/usage/jam/status-page.html#board)).
The board has no comments: a person talks to the session in the agent chats beside it, and points at what they mean.
When the board is framed, each click and selection on it tells the status page what it points at,
by `postMessage` to the frame's parent:

```json
{"type": "jam-point", "point": {"request": "COV-700", "page": "help/concepts/releases.md", "lines": [12, 14], "slot": "3", "text": "Each release has ship notes"}}
```

`page` is the page's path under `metafore/books/`;
`lines` are the first and last lines of the page's source that the point covers, a change's being the lines of its anchor;
`slot` is there only for a point in a change;
and `text` is the text selected, or the change's text, cut to 80 characters.
Clicking a page in the tree points at the page alone, with no `lines`.
The board posts with the target origin `*`:
only the Jam app and the preview's own pages may frame it ([Framing](https://aethons-tools-jam.pages.dev/architecture/next/usage/jam/previews.html#framing-the-jam-pane)).

## Its other pages

* [](manual-specboard-render.md): how the server loads a request's catalog and renders the open page with the request applied and marked, and how the screen repaints it keeping the selection.
* [](manual-specboard-marks.md): how the server writes the request's anchors, hashes, and `request.yml`, so nobody types one.
* [](manual-specboard-check.md): **Check**, what the gate runs on a request, with the request applied, and `vale` on its text.
* [](manual-specboard-coediting.md): each open slot, and each page the request adds, as a Yjs document that everyone's edits merge into.
* [](manual-specboard-checkpoints.md): the commit and push two minutes after a request's last edit, and how the session proposes it when a person says it's ready.

## Limits

* One server per studio; every request shares it.
* The whiteboard renders the open page only.
Nav and the site's search show in the books' build.
* Front matter and a table can't take an anchor, and a nav entry can't be removed with one,
so the whiteboard can't make those changes ([Where a change can't go](manual-specboard-marks.md#where-a-change-cant-go)).
* What a person points at reaches the session only from the status page: the board alone has no chat.
* The server trusts `X-Jam-User` for names only;
who may open the whiteboard is the preview's `preview` right.
