import type { EngineInterface } from 'claude-code'

import { baseName, folderOf, isAbsolute, hasHidden, samePath, separatorOf } from './notes'

// The one place VeroMemo touches the file system, and only to read. It reads the memory
// files the engine lists for the session, and, for auto memory, the plain `.md` files in
// the one folder that holds the engine-listed MEMORY.md. No path comes from a note's
// text, from the index's links or from anything typed. `tests/smoke.sh` checks that
// `$.fs.read`, `$.fs.stat` and `$.fs.list` are called nowhere else.

// The most read of one file, of all files in one reading, how many listed files and how
// many notes are read.
export const READ_CAP = 256 * 1024
export const TOTAL_CAP = 4 * 1024 * 1024
export const MAX_LISTED = 200
export const MAX_NOTES = 200

// One file as read: its text (at most READ_CAP bytes of it), or why there is none.
export type ReadFile = {
  path: string
  label: string
  tokens: number
  isLoaded: boolean
  bytes: number
  mtimeMs: number
  text?: string
  isCut?: boolean
  reason?: string
}

export type AutoMemory = {
  // why the folder was not listed, when it was not
  reason?: string
  index?: ReadFile
  notes: ReadFile[]
  // how many note files were left out over MAX_NOTES
  more: number
  // every name in the folder, for the index check
  names: string[]
  // every entry of the folder as a path (links, folders, dot-files and notes past
  // MAX_NOTES too), for the twin check
  paths?: string[]
}

export type Reading = {
  files: ReadFile[]
  // how many listed files were left out over MAX_LISTED
  moreListed: number
  // every file the engine listed but the index, with its group, for the twin check
  listed?: { path: string; label: string }[]
  auto?: AutoMemory
  // whether the engine says memory paths may be shown (isPersistedOffBox === false)
  showsPaths: boolean
  root: string
  home: string
}

export const REASON = {
  link: 'a symbolic link, so VeroMemo does not read it',
  notFile: 'not a regular file, so VeroMemo does not read it',
  unreadable: 'VeroMemo could not read this file',
  budget: 'not read: VeroMemo reads at most 4 MB of memory files at a time',
  badIndex: 'the auto-memory index is not a plain MEMORY.md file, so its folder is not listed',
  unlisted: 'the auto-memory folder could not be listed',
  elsewhere: 'reached through a link, so VeroMemo does not read it',
  changed: 'changed while VeroMemo read it; reload to read it again',
}

// What one reading carries along: the bytes it may still read, and each folder's real
// path, asked once.
type Pass = { left: number; folders: Map<string, Promise<string | undefined>> }

// Where a folder really is, links followed; undefined when it is no folder.
function realFolder($: EngineInterface, folder: string, r: Pass): Promise<string | undefined> {
  let real = r.folders.get(folder)
  if (real === undefined) {
    real = $.fs.stat(folder, { resolve: true }).then(
      stat => (stat.kind === 'dir' ? stat.realPath : undefined),
      () => undefined,
    )
    r.folders.set(folder, real)
  }
  return real
}

// Reads one file the engine listed, or one entry of the folder listing: its stat first,
// then at most READ_CAP bytes, never a link or anything but a regular file. The file must
// really be where its name says, its folder's real path and its own name, so a link on
// the way (a file swapped for one after the listing included) is not read; and the text
// is kept only when a second stat after the read finds the same file.
async function readOne($: EngineInterface, file: Omit<ReadFile, 'bytes' | 'mtimeMs'>, r: Pass): Promise<ReadFile> {
  const stat = await $.fs.stat(file.path, { resolve: true }).catch(() => undefined)
  if (stat === undefined) return { ...file, bytes: 0, mtimeMs: 0, reason: REASON.unreadable }
  const base = { ...file, bytes: stat.size, mtimeMs: stat.mtimeMs }
  if (stat.isLink) return { ...base, reason: REASON.link }
  if (stat.kind !== 'file') return { ...base, reason: REASON.notFile }
  const folder = await realFolder($, folderOf(file.path) || (file.path.startsWith('/') ? '/' : '.'), r)
  const expected = folder === undefined ? undefined : `${folder.replace(/[\\/]+$/, '')}${separatorOf(folder)}${baseName(file.path)}`
  if (expected === undefined || stat.realPath === undefined || !samePath(stat.realPath, expected)) return { ...base, reason: REASON.elsewhere }
  const length = Math.min(stat.size, READ_CAP)
  if (length > r.left) return { ...base, reason: REASON.budget }
  r.left -= length
  if (length === 0) return { ...base, text: '' }
  const text = await $.fs.read(file.path, { offset: 0, length }).catch(() => undefined)
  if (typeof text !== 'string') return { ...base, reason: REASON.unreadable }
  const after = await $.fs.stat(file.path, { resolve: true }).catch(() => undefined)
  const isSame = after !== undefined && !after.isLink && after.kind === 'file' && after.size === stat.size && after.mtimeMs === stat.mtimeMs && after.realPath === stat.realPath
  if (!isSame) return { ...base, reason: REASON.changed }
  return { ...base, text, ...(stat.size > READ_CAP && { isCut: true }) }
}

// The auto-memory folder: only when the listed path is an absolute path to a plain
// MEMORY.md, never a link. Its plain `.md` files, the index left out, at most MAX_NOTES.
async function readAuto($: EngineInterface, listed: { path: string; tokens: number }, r: Pass): Promise<AutoMemory> {
  const path = listed.path
  const none = (reason: string): AutoMemory => ({ reason, notes: [], more: 0, names: [] })
  if (!isAbsolute(path) || baseName(path) !== 'MEMORY.md' || hasHidden(path)) return none(REASON.badIndex)
  const index = await readOne($, { path, label: 'AutoMem', tokens: listed.tokens, isLoaded: true }, r)
  if (index.reason === REASON.link || index.reason === REASON.notFile || index.reason === REASON.elsewhere) return none(REASON.badIndex)
  const folder = folderOf(path)
  const entries = await $.fs.list(folder).catch(() => undefined)
  if (entries === undefined) return { ...none(REASON.unlisted), index }
  // a name holding a separator is no plain name in this folder: left out of everything
  const named = entries.filter(entry => !entry.name.includes('/') && !entry.name.includes('\\'))
  const names = named.map(entry => entry.name)
  const plain = named
    .filter(entry => entry.kind === 'file' && !entry.isLink && /\.md$/i.test(entry.name) && entry.name !== 'MEMORY.md' && !entry.name.startsWith('.'))
    .map(entry => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const sep = separatorOf(path)
  const notes: ReadFile[] = []
  for (const name of plain.slice(0, MAX_NOTES)) {
    notes.push(await readOne($, { path: `${folder}${sep}${name}`, label: 'AutoMem', tokens: 0, isLoaded: false }, r))
  }
  return { index, notes, more: Math.max(0, plain.length - MAX_NOTES), names, paths: names.map(name => `${folder}${sep}${name}`) }
}

// What a request is decided on when its button is pressed, asked again then: whether
// memory paths may be shown, and every path the file's twins are counted among - the
// files the engine lists for its group now, or every entry of an auto-memory note's
// folder now. `paths` is undefined when the folder cannot be listed.
export async function pressedNow($: EngineInterface, file: string, label: string): Promise<{ showsPaths: boolean; paths?: string[] }> {
  const breakdown = (await $.session.usage({ breakdown: 'summary' })).context.breakdown
  if (breakdown === undefined) throw new Error('no breakdown')
  const showsPaths = breakdown.isPersistedOffBox === false
  if (label !== 'AutoMem') {
    // without the engine's list nothing tells this file from a twin: no answer
    if (!Array.isArray(breakdown.memoryFiles)) throw new Error('no memory files')
    return { showsPaths, paths: breakdown.memoryFiles.filter(f => f.type === label).map(f => f.path) }
  }
  const folder = folderOf(file)
  const entries = await $.fs.list(folder).catch(() => undefined)
  if (entries === undefined) return { showsPaths }
  const sep = separatorOf(file)
  return { showsPaths, paths: entries.filter(e => !e.name.includes('/') && !e.name.includes('\\')).map(e => `${folder}${sep}${e.name}`) }
}

// Everything the pane draws from: the engine's list of the session's memory files
// (estimated locally: `summary` sends no request), each read, and the auto-memory folder.
export async function readMemory($: EngineInterface): Promise<Reading> {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const breakdown = usage.context.breakdown
  if (breakdown === undefined) throw new Error('no breakdown')
  const root = await $.session.root().catch(() => '')
  const home = (await $.env.get('HOME').catch(() => undefined)) ?? (await $.env.get('USERPROFILE').catch(() => undefined)) ?? ''
  const r: Pass = { left: TOTAL_CAP, folders: new Map() }
  const listed = Array.isArray(breakdown.memoryFiles) ? breakdown.memoryFiles : []
  const files: ReadFile[] = []
  let auto: AutoMemory | undefined
  const others = listed.filter(f => f.type !== 'AutoMem')
  for (const f of others.slice(0, MAX_LISTED)) {
    files.push(await readOne($, { path: f.path, label: f.type, tokens: f.tokens, isLoaded: true }, r))
  }
  const autoListed = listed.find(f => f.type === 'AutoMem')
  if (autoListed !== undefined) auto = await readAuto($, autoListed, r)
  return {
    files,
    moreListed: Math.max(0, others.length - MAX_LISTED),
    listed: others.map(f => ({ path: f.path, label: f.type })),
    ...(auto !== undefined && { auto }),
    showsPaths: breakdown.isPersistedOffBox === false,
    root,
    home,
  }
}
