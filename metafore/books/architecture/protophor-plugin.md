---
summary: "The protophor plugin: the aethons-tools/protophor repository, which is a Claude Code marketplace holding one plugin, protophor; the plugin's skills and its one command, protophor; protophor.yml, which tells the tools a repository's branches, checks, and site; book.yml's label; how a release is built and pinned; and how Jam installs it. Protophor's own books live in the same repository."
read_when: You are changing what the protophor plugin holds, releasing it, adding protophor to a role or to a repository, writing or reading protophor.yml, or a studio has no protophor command or skill.
owns: the aethons-tools/protophor repository's layout, the aethons-tools marketplace, the plugin's skills and the protophor command's subcommands, the protophor.yml format and its defaults, book.yml's label, and the release (the plugin branch and its tags). Does NOT own the books' format, requests, the map, the book build or the spec board (their own pages in this book), or how cove uses the plugin (cove's protophor.md).
prereqs: cove's protophor.md for why protophor is a plugin and what cove keeps
tier: leaf
updated: 2026-12-13
---
# The protophor plugin

Protophor is a Claude Code plugin, `protophor`,
in the `aethons-tools` marketplace.
Its repository, `aethons-tools/protophor`, holds the plugin, its tools' sources, and protophor's own books.
A role has protophor when its model spec lists `protophor@aethons-tools` in its plugins
([Model-specs](https://aethons-tools-jam.pages.dev/architecture/next/usage/jam/model-specs.html)).
Cove is one repository that uses it ([Protophor in cove](https://aethons-tools-jam.pages.dev/architecture/next/protophor.html)).

A repository's books and requests stay in its `metafore/` folder:
the folder keeps the name it had before the plugin was named protophor.

This page is the first page of protophor's architecture book,
with the pages that describe protophor.

## The repository

```text
.claude-plugin/marketplace.json  the aethons-tools marketplace: one plugin, protophor
plugin/                          what the marketplace installs, as built on the plugin branch
  .claude-plugin/plugin.json     the plugin's name and version
  skills/protophor/SKILL.md       books, requests, and the map
  skills/spec-board/SKILL.md     the spec board
  bin/protophor                   the command
  lib/                           the executables and their packages
src/
  bookbuild/                     the book build and the request tool, with package.json and its lockfile
  specboard/                     the spec board, with package.json and its lockfile
  cli/                           the protophor command
protophor.yml                     the tools' settings for this repository
metafore/
  books/architecture/            protophor's architecture book
  requests/                      its open requests
```

The repository is public, as cove is.
On `main`, `plugin/` holds the skills and `plugin.json`, but no `lib/`.
`marketplace.json` names the plugin's source as this repository at the `plugin` branch, in the folder `plugin/`,
so Claude Code installs a built plugin.

## The skills

`protophor`
: Tells an agent how to read and change a repository's books:
the layout under `metafore/`, a page's front matter, a request's anchors and `request.yml`,
and the `protophor` commands that check, build, and apply them.
It holds the format, not a team's process:
who approves a request, and when it lands, are the role's to say.

`spec-board`
: The spec board's skill, which jam-studio-base seeds today:
when to open a board, and how to run it with `keep_start`, expose it, and post the link.
It runs `${CLAUDE_PLUGIN_ROOT}/bin/protophor board`.

## The protophor command

`bin/protophor` runs the executable in `lib/` for the machine's architecture.
The executable is built with Node's single-executable support, as `specboard` is today,
so a studio needs no `node` or `npm`.
A release holds it gzipped, as `protophor-<os>-<arch>.gz`, because GitHub takes no file over 100 MB.
The first run unpacks it into `$XDG_CACHE_HOME/protophor/` (`~/.cache/protophor/` without it), beside links to the rest of `lib/`,
since the plugin's own folder may be read-only.
Every subcommand runs in the repository at the current directory, or at `--root`.

| Command | Does | Today |
| --- | --- | --- |
| `protophor build [--requests <id,…\|all>]` | Builds the books, the working tree as the version its branch is | `just manual`, `cli.js` |
| `protophor site [--customer]` | Writes the team site, or the customer site, for the repository to publish | `just manual-site`, `specboard site` |
| `protophor request check\|apply\|remove\|overlay` | The request commands | `just request` |
| `protophor board serve\|new\|open\|tidy` | The spec board | `specboard` |
| `protophor --version` | Prints the plugin's version and its packages' | `specboard --version` |

The arguments are the ones each tool takes today.
`protophor build` and `protophor site` find the books themselves:
every folder under `metafore/books/` that holds a `book.yml`.

## protophor.yml

`protophor.yml` at the repository's root tells the tools what they can't find in `metafore/`.
It replaces `specboard.yml`.
Every key has a default, so a repository that takes the defaults needs no file,
and an unknown key is an error.

```yaml
main: main                        # the as-is branch: requests are written on it
release: release                  # the released branch, Released on the site
request_branch: manual/request-{id}
site:
  title: Jam books                # the team site's title; the repository's name (its origin's) by default
  customer:                       # omit for no customer site
    book: help                    # the book the customer site builds
    base: /app/manual/            # its path on its host
    back: {text: Back to Jam, href: /app/}   # the link at the top of each page
checks:
  vale: scripts/vale.sh           # takes page paths; omit to skip
  audit:                          # the docs-audit skill; omit to skip
    path: metafore/books/architecture
    exclude: [superpowers/*]
    repo_url: https://github.com/aethons-tools/cove/blob/main
```

`main`, `release`, `request_branch`, and `checks` are `specboard.yml`'s keys,
but `checks.vale` has no default: `specboard.yml`'s was `scripts/vale.sh`.
A repository that ran Vale without setting it sets `checks.vale: scripts/vale.sh` when it renames its file.
`site` takes the place of what cove's scripts and the book build hard-code today:
the team site's title, the customer book, its base, and its link back to the app.

## A page's label

`book.yml` takes a `label`:
the prefix of its pages' labels in a ticket's `page:` label.
It's empty by default; otherwise it ends in `/` ([Page labels](metafore-map.md#page-labels)).
Cove's architecture book sets `label: arch/`.
Protophor's own architecture book sets `label: protophor/`,
so `page:protophor/metafore-requests` and `page:arch/metafore-requests` can't be confused.

## A release

Protophor's release workflow runs when a `v<version>` tag is pushed on `main`.
It builds `lib/` for each architecture Jam's studio images run on, linux x64 and arm64,
checks it with `protophor --version` on each,
and commits `plugin/` with `bin/` and `lib/` to the `plugin` branch,
tagged `plugin-v<version>`.
`plugin.json`'s `version` is the tag's version,
and so is `src/cli/package.json`'s, which `protophor --version` prints:
the workflow fails when they differ.
To release, raise both in a pull request, then tag its merge on `main`.

A studio gets the plugin when its image is built ([Model-spec harness layer](https://aethons-tools-jam.pages.dev/architecture/next/usage/jam/model-spec-harness.html)),
from the `plugin` branch as it is then.
A repository's gate and site build don't run a plugin:
they run a pinned copy of `src/` ([Protophor in cove](https://aethons-tools-jam.pages.dev/architecture/next/protophor.html)).
A release that changes a format,
such as a new key in `request.yml`,
reaches a repository's pages in the same pull request that moves its pin.

## In Jam

Jam knows the `aethons-tools` marketplace
as the source `aethons-tools/protophor`,
beside `claude-plugins-official`.
Adding it is a code change in `internal/jam/modelspec`,
as adding any marketplace is.
An operator adds the plugin to a role in the console, in the model spec's **Plugins**.

The spec board's Jam features, the status page's Board and pointing,
work when the board runs in a Jam studio, as they do with request COV-661;
elsewhere, the board works without them.
Their interface stays in cove, with the status page ([Board](https://aethons-tools-jam.pages.dev/architecture/next/usage/jam/status-page.html#board)):
the session and preview that Jam frames as the Board,
and the `jam-point` message the board sends when you point at a page.
Protophor's board keeps both as COV-661 sets them out,
so a change to either is a change to cove's status view page and to protophor, released together.

## Protophor's books

Protophor writes its own pages as it asks other repositories to:
an architecture book in `metafore/books/architecture/`, with requests in `metafore/requests/`.
Its workflow builds them with `protophor site`
and publishes the team site on GitHub Pages, at `https://aethons-tools.github.io/protophor/`;
there is no customer site.
Its tickets are in the COV team in Linear, labeled with its pages, such as `page:protophor/book-build`.

## The move

These pages moved from cove's architecture book into protophor's,
with their text as it was when they moved:
`markdown-books.md`, `book-build.md`, `manual-diagrams.md`, `metafore-requests.md`, `metafore-map.md`,
and `manual-specboard.md` with its four pages:
`-marks`, `-check`, `-checkpoints`, and `-coediting`.
This page takes the place of `specboard-skill.md`, which went.
Where those pages named `manual/bookbuild/`, `manual/specboard/`, `just`, or `specboard.yml`,
they name `src/`, the `protophor` command, and `protophor.yml` instead,
and where they named a book by its name to give it a label, they name `label`.
Their links to cove's pages go to cove's team site.
