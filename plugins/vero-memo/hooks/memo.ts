// What the pane draws, worked out from what was read: pure, no `$`. Every string that
// reaches an element is cleaned here; the raw path stays only for the requests, which
// check it again before it goes anywhere.

import {
  ISSUE,
  baseName,
  cleaned,
  dateOf,
  estimateTokens,
  frontMatter,
  groupRank,
  hasTwin,
  groupTitle,
  indexIssues,
  indexLinks,
  isAmbiguous,
  offerOf,
  shortPath,
  shownPath,
  sizeLabel,
  targetOf,
} from './notes'
import type { Offer, Target } from './notes'
import type { ReadFile, Reading } from './reader'

export type Row = {
  id: string
  // the file's path as the engine or the folder listing gave it: for the requests only
  path: string
  label: string
  title: string
  kind: string
  description: string
  size: string
  isLoaded: boolean
  offer: Offer
  // what a request names, already checked; absent: the row offers no request, and
  // `noRequest` says why
  target?: Target
  noRequest?: string
  // the note's text without its front matter; absent when it was not read
  body?: string
  reason?: string
  isCut: boolean
  stamp: string
  issue?: string
  hay: string
}

export type Group = {
  label: string
  title: string
  // a dim line under the title (the auto-memory index)
  note?: string
  reason?: string
  rows: Row[]
  // names the index links to that are not in the folder
  missing: string[]
  // files left out over the cap
  more: number
}

export type Memo = { header: string; groups: Group[]; isEmpty: boolean; showsPaths: boolean }

export const NO_REQUEST = {
  index: 'this is the index MEMORY.md, so VeroMemo puts no request for it into the prompt box',
  badName: "this file's name cannot be put into a request, so VeroMemo offers none",
  twin: 'another file here has this name and its path cannot be shown, so VeroMemo offers no request',
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function rowOf(file: ReadFile, id: string, reading: Reading): Row {
  const fm = file.text !== undefined ? frontMatter(file.text) : { body: undefined }
  const isAuto = file.label === 'AutoMem'
  const short = shortPath(file.path, reading.root, reading.home)
  const where = reading.showsPaths ? short : baseName(file.path)
  const name = 'name' in fm ? fm.name : undefined
  // a note by its own name, else its file name; any other file by where it is
  const title = isAuto ? (name !== undefined ? cleaned(name, 80) : shownPath(baseName(file.path), 120)) : shownPath(where, 120)
  const description = 'description' in fm && fm.description !== undefined ? cleaned(fm.description, 160) : ''
  const kind = 'kind' in fm && fm.kind !== undefined ? cleaned(fm.kind, 12) : ''
  const size = file.isLoaded ? sizeLabel(file.tokens) : sizeLabel(estimateTokens(file.bytes), true)
  const offer = offerOf(file.label)
  // the index is never a note to update or remove, whatever folder or case it is in
  const isIndex = baseName(file.path).toLowerCase() === 'memory.md'
  const target = offer === 'none' || isIndex ? undefined : targetOf(isAuto ? name : undefined, file.path, isAuto ? undefined : file.label)
  const noRequest = offer === 'none' ? undefined : isIndex ? NO_REQUEST.index : target === undefined ? NO_REQUEST.badName : undefined
  return {
    id,
    path: file.path,
    label: file.label,
    title: title === '' ? shownPath(baseName(file.path), 120) : title,
    kind,
    description,
    size,
    isLoaded: file.isLoaded,
    offer: target === undefined ? 'none' : offer,
    ...(target !== undefined && { target }),
    ...(noRequest !== undefined && { noRequest }),
    ...(fm.body !== undefined && { body: fm.body }),
    ...(file.reason !== undefined && { reason: file.reason }),
    isCut: file.isCut === true,
    stamp: `${shownPath(where, 120)} · modified ${dateOf(file.mtimeMs)}`,
    hay: `${title}\n${description}\n${kind}\n${fm.body ?? ''}`.toLowerCase(),
  }
}

// A row whose file's base name reads as another's of its group (`hasTwin()`: every file the
// engine listed for the group, or every entry of the notes' folder, drawn or not): its
// request must carry the path, or it would name both. Where it cannot, the row offers none.
function markTwins(rows: Row[], showsPaths: boolean, paths: readonly string[] = rows.map(r => r.path)) {
  for (const r of rows) {
    if (r.target === undefined || !hasTwin(r.path, paths)) continue
    const target: Target = { ...r.target, isTwin: true }
    if (isAmbiguous(target, showsPaths)) {
      delete r.target
      r.offer = 'none'
      r.noRequest = NO_REQUEST.twin
    } else r.target = target
  }
  return rows
}

// The groups in their fixed order, each file in the order the engine listed it, the
// auto-memory notes by file name with the index's disagreements marked.
export function memoOf(reading: Reading): Memo {
  const byLabel = new Map<string, ReadFile[]>()
  for (const f of reading.files) byLabel.set(f.label, [...(byLabel.get(f.label) ?? []), f])
  const labels = [...byLabel.keys()].sort((a, b) => groupRank(a) - groupRank(b) || (a < b ? -1 : a > b ? 1 : 0))
  const groups: Group[] = labels.map((label, g) => ({
    label,
    title: groupTitle(label),
    rows: markTwins(
      byLabel.get(label)!.map((f, i) => rowOf(f, `${g}-${i}`, reading)),
      reading.showsPaths,
      reading.listed?.filter(l => l.label === label).map(l => l.path),
    ),
    missing: [],
    more: 0,
  }))
  if (reading.moreListed > 0 && groups.length > 0) groups.at(-1)!.more = reading.moreListed

  let loaded = reading.files.length
  let tokens = reading.files.reduce((sum, f) => sum + f.tokens, 0)
  const auto = reading.auto
  if (auto !== undefined) {
    if (auto.index !== undefined) {
      loaded++
      tokens += auto.index.tokens
    }
    const rows = markTwins(auto.notes.map((f, i) => rowOf(f, `a-${i}`, reading)), reading.showsPaths, auto.paths)
    let missing: string[] = []
    if (auto.index?.text !== undefined && auto.reason === undefined) {
      const issues = indexIssues(
        indexLinks(auto.index.text),
        auto.notes.map(f => baseName(f.path)),
        auto.names,
      )
      missing = issues.missing.map(name => cleaned(name, 120))
      for (const row of rows) if (issues.unlinked.has(baseName(row.path))) row.issue = ISSUE.unlinked
    }
    const index = auto.index
    groups.push({
      label: 'AutoMem',
      title: groupTitle('AutoMem'),
      note:
        index === undefined
          ? 'The index MEMORY.md is always loaded; the notes are read when Claude needs them.'
          : `The index MEMORY.md (${sizeLabel(index.tokens)}) is always loaded; the notes are read when Claude needs them.`,
      ...(auto.reason !== undefined && { reason: auto.reason }),
      rows,
      missing,
      more: auto.more,
    })
  }
  const onDemand = auto?.notes.length ?? 0
  const header = [`${plural(loaded, 'memory file')} loaded`, `${sizeLabel(tokens)} tokens`, ...(auto !== undefined ? [`${plural(onDemand, 'note')} on demand`] : [])].join(' · ')
  return {
    header,
    groups,
    isEmpty: groups.every(g => g.rows.length === 0 && g.missing.length === 0 && g.reason === undefined),
    showsPaths: reading.showsPaths,
  }
}
