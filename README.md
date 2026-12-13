# protophor

Skills for building with the protophor method: the `protophor` Claude Code plugin.

Its architecture book is in `metafore/books/architecture/`: start at its map, `INDEX.md`.
It is published at https://aethons-tools.github.io/protophor/.

The tools' sources are in `src/`:
the book build in `src/bookbuild/`, and the spec board in `src/specboard/`.
Each has its own tests. Run them with Node 22 or later, from the repository's root:

```sh
(cd src && npm ci && npm test)
(cd src/specboard && npm ci && npm test)
```

The spec board's tests use the book build's packages, so run `npm ci` in `src/` first.
