# The protophor command

`protophor`, the plugin's one command ([`protophor-plugin.md`](../../metafore/books/architecture/protophor-plugin.md), "The protophor command"):
it runs the book build, the request commands, and the spec board,
in the repository at the current directory, or at `--root`.

```sh
protophor build [--requests <id,…|all>] [<option>...] [<book>...]   # the books, the working tree as the version its branch is
protophor site [--customer] [<option>...] [<book>...]               # the team site, or the customer site, to publish
protophor request check|apply|remove|overlay ...                    # the request commands
protophor board serve|new|open|tidy ...                             # the spec board
protophor --version                                                 # the plugin's version and its packages'
```

`build` and `site` take the book build's options (`src/bookbuild/cli.js`),
and fill in the ones not given:
`--out`, `.protophor/build/`, `.protophor/site/` or `.protophor/customer/` in the repository;
the books, every folder under `metafore/books/` that holds a `book.yml`;
and the versions.
`build` builds the working tree as the version its branch is:
`protophor.yml`'s `main` as Next, its `release` as Released, and any other branch as its own name.
`site` builds `release` as Released and `main` as Next, and, when `main` has requests,
`main` with all of them applied as Goal;
the customer site is `release` as Released.
A `--tree` or a `--branch` replaces them.
`request` and `board` take their tools' arguments as they are.

From source, run it as `node src/cli/protophor.js`, after `npm ci` in `src/` and `src/specboard/`.

## The executable

`node sea/build.js`, with Node 22, after `npm ci` here (esbuild and postject),
builds the command as the plugin holds it into `dist/`:
`bin/protophor` runs `lib/protophor-<os>-<arch>`, a Node single executable application,
which loads its packages and the book build from `lib/`.
It builds the executable for the machine it runs on, and ends with `bin/protophor --version`.
A release gzips the executable, as `lib/protophor-<os>-<arch>.gz`, since GitHub takes no file over 100 MB;
`bin/protophor` unpacks it on its first run into `$XDG_CACHE_HOME/protophor/` (`~/.cache/protophor/` without it), beside links to the rest of `lib/`.
`test/dist.test.js` tests what it built; without `dist/` it skips.

## Modules

| Module | What it owns |
|--------|--------------|
| `cli.js` | The subcommands, for both entries. |
| `protophor.js` | The command from source. |
| `bin/protophor` | The plugin's `bin/protophor`: runs the executable for the machine, unpacking a gzipped one first. |
| `sea/main.js` | The executable's main: restarts itself with the studio's proxy and certificates, runs a `.js` file as `node` would, or the subcommands, with the spec board's client and workers from the executable and the rest from `lib/`. |
| `sea/build.js` | Installs `lib/`, bundles `sea/main.js` and the spec board's client and workers with esbuild, and makes the executable (postject). |
