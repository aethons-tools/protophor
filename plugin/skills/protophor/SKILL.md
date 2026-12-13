---
name: protophor
description: Use when you read, write, or change a repository's books in metafore/books/ or its requests in metafore/requests/, write metafore/map.yml or protophor.yml, or build, check, or apply them with the protophor command (protophor build, site, request). Holds the books' layout, a page's front matter, request anchors and request.yml, and the commands.
---

# Protophor: books, requests, and the map

A repository that uses protophor keeps its docs as Markdown **books** in `metafore/books/`,
and each change to them that hasn't landed yet as a **request** in `metafore/requests/`.
This skill has the format and the `protophor` command.
It doesn't say who approves a request or when it lands: your role says that.
To write a request with a person on a whiteboard, use the spec-board skill.

The detail behind each section is in protophor's architecture book,
at `https://aethons-tools.github.io/protophor/architecture/next/<page>.html`:
`markdown-books`, `metafore-requests`, `metafore-map`, `book-build`, `manual-diagrams` and `protophor-plugin`.

## The layout

```text
protophor.yml              the tools' settings; optional
metafore/
  books/<book>/            a book: book.yml, nav.md, its pages, images/, attachments/
  requests/<id>/           a request: request.yml, and its new pages at their paths under books/
  map.yml                  the map of the project in Jam's status view; optional
```

A book is a folder with a `book.yml`:

```yaml
name: architecture        # the book's name in URLs
title: Architecture
label: arch/              # its pages' labels' prefix in a ticket's page: label; empty by default, else ends in /
nav: [nav.md]             # each area's nav.md: a nested bullet list of links to pages
internal_areas: []        # areas the customer site drops whole
exclude: []               # folders that are not pages
```

A page is a `.md` file in the book, other than a `nav.md`.
Its id is its path without `.md`, unless its front matter sets `id`;
its label is the book's `label` and its id, such as `arch/usage/jam/projects`.
Images go in an `images/` folder and HTML mockups in `attachments/`, beside the pages that use them.

## A page

YAML front matter, then the title as the only level-1 heading:

```markdown
---
id: projects/agent-context
---
# Telling a project's agents what they need to know
```

The front matter can also hold `internal: true` (the page is team-only), `normative: true` (it states rules),
and a docs tree's metadata, such as `summary`, `read_when`, `owns`, `prereqs`, `tier` and `updated`.

The Markdown is CommonMark with GitHub's tables, and no raw HTML but comments
and a `<table>` that GitHub's tables can't hold.
Write one clause per line.

- Link to a page by its relative `.md` path, with `#slug` for a section: `[](agent-context.md)` shows the page's title.
  The build fails on a link to a page or section that isn't there.
- Definition lists: a term on its own line, then `: ` and its text, then a blank line.
- `:::note` … `:::` is a note; `:::internal` … `:::`, or `:internal[a phrase]`, is team-only.
- An image needs its alt text, and a diagram is a ```` ```mermaid alt="…" ```` fence.

## Requests

A request is a folder `metafore/requests/<id>/`, named for its parent issue, such as `COV-700`,
and anchors in the pages that mark the text it changes.
A page keeps its as-is text: the anchors only mark it.

| Anchor | Its slot has |
| --- | --- |
| `:::mf-change{req=COV-700 id=1}` … `:::` around blocks, or `:mf-change[text]{req=COV-700 id=1}` inline | `anchored` and `text`: the text replaces what it encloses |
| `::mf-insert{req=COV-700 id=2}` on its own line, or `:mf-insert{req=COV-700 id=2}` inline | `text`: inserted there |
| `:::mf-delete{req=COV-700 id=3}` … `:::` around blocks | `anchored`: what it encloses goes |

```yaml
# metafore/requests/COV-700/request.yml
title: Improve ADR 0001                 # required
changelog: Updated ADR 0001's prerequisites   # required: one line for the Changes pages
standing: false                         # true for a request Apply empties but keeps
after: []                               # the requests this one is written against
removes:                                # pages it removes, by path under metafore/books/, and their hash
  architecture/decisions/0002-old.md: sha256:9b1c…
slots:
  1:
    anchored: sha256:3f2a…              # the hash of the enclosed text
    text: |
      The new text, in Markdown.
```

Any other field is an error.
Every other file in the request's folder is a new page, at its path under `metafore/books/`.

- A slot's `anchored` hash is SHA-256 over the enclosed text with other anchors stripped and whitespace collapsed.
  Don't work it out by hand: the spec board writes it, and `protophor request check` reports a slot whose text has changed under it as `stale`.
- Never put an anchor inside another request's anchor: that puts the two in conflict.
  To change text that an open request changes, write your anchors in that request's slot `text`, and name it in `after`.
- `protophor request check` lists the findings. An `error` fails the gate;
  a `decision` (`conflict`, `stale`, `unanchored`, `not-after`, `after-cycle`) stops Apply until someone settles it.

## protophor.yml

Every key has a default, so a repository that takes them needs no file. An unknown key is an error.

```yaml
main: main                        # the as-is branch: requests are written on it
release: release                  # the released branch, Released on the site
request_branch: manual/request-{id}
site:
  title: Jam books                # the team site's title; the repository's name by default
  customer:                       # omit for no customer site
    book: help
    base: /app/manual/
    back: {text: Back to Jam, href: /app/}
checks:                           # what the spec board's Check runs besides the build
  vale: scripts/vale.sh           # omit to skip
  audit: {path: metafore/books/architecture, exclude: [superpowers/*], repo_url: https://github.com/<owner>/<repo>/blob/main}
```

## The command

`protophor` is on the Bash tool's `PATH`; elsewhere, such as in `keep_start`, run `${CLAUDE_PLUGIN_ROOT}/bin/protophor`.
Every subcommand runs in the git repository of the current directory, or at `--root <dir>`.

| Command | Does |
| --- | --- |
| `protophor build [--requests <id,…\|all>]` | Builds the books, the working tree as the version its branch is, into `.protophor/build/`. A broken link or page fails it. |
| `protophor site [--customer]` | Writes the team site (`release` as Released, `main` as Next, and `main` with its requests as Goal), or the customer site, into `.protophor/site/` or `.protophor/customer/`, for the repository to publish. |
| `protophor request check [--json]` | Lists the requests' and the map's findings; exits 1 on an error. |
| `protophor request apply <id>` | Lands a ready request: puts its text in place, strips its anchors, and deletes its folder. |
| `protophor request remove <id>` | Drops a request: strips its anchors, keeps the as-is text, and deletes its folder. |
| `protophor request overlay <page> (<id>… \| --all)` | Prints a page with requests applied and marked. |
| `protophor board …` | The spec board: the spec-board skill. |
| `protophor --version` | The plugin's version and its packages'. |

`build` and `site` take the book build's options too, such as `--out <dir>` and `--strict`: run `protophor` with no arguments for its usage, which lists them.
A diagram needs a headless Chrome: `$JAM_BROWSER`, else `/opt/chrome-headless-shell/chrome-headless-shell`.
