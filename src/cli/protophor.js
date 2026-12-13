#!/usr/bin/env node
// protophor.js: the protophor command from source; its subcommands are in
// cli.js. The book build is src/bookbuild/, with src/'s packages, and the
// spec board src/specboard/, with its own.
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { run } from './cli.js'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const version = (dir) => JSON.parse(readFileSync(join(src, dir, 'package.json'), 'utf8')).version
await run(process.argv.slice(2), {
  bookbuild: join(src, 'bookbuild'),
  books: src,
  version: version('cli'),
  board: { home: join(src, 'specboard'), version: version('specboard') },
})
