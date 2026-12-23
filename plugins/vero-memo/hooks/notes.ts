// The pure rules of VeroMemo: how a memory file's text is cleaned for drawing, what its
// front matter says, how the files are grouped and labelled, what the index MEMORY.md
// gets wrong, and the two sentences a button puts into the prompt box. No `$` here.

// --- cleaning -------------------------------------------------------------------------

// Terminal colour and cursor codes, then every other control or format character but the
// zero-width joiner, which holds a joined emoji together.
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[ -/]*[0-~])|\u009b[0-?]*[ -/]*[@-~]/g
const HIDDEN = /[\p{Cc}\p{Cs}\u2028\u2029]|(?!\u200d)\p{Cf}/gu

// Cut to at most `max` characters (code points), the last one an ellipsis when cut.
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const chars = Array.from(text.slice(0, max * 2 + 2))
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text
}

// A text as one line of the pane: escape codes out, control and format characters as
// spaces, runs of spaces one, at most `max` characters.
export function cleaned(text: string, max: number): string {
  const flat = text.slice(0, max * 4 + 64).replace(ESCAPES, '').replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim()
  return cut(flat, max)
}

// One line of a note's text as the pane draws it: the same cleaning, but its indentation
// kept, so a list or a code block still reads as one.
export function bodyLine(line: string, max: number): string {
  return cut(line.slice(0, max * 4 + 64).replace(ESCAPES, '').replace(HIDDEN, ' ').trimEnd(), max)
}

// What no one sees in a name, or what breaks its line: every control and format character
// (a tab and a line break too), lone surrogate halves, line and paragraph separators.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u
const UNSEEN_ALL = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu
export const hasHidden = (text: string) => UNSEEN.test(text)

// A path as the pane draws it: each hidden character as `<U+XXXX>`, so a strange file
// name shows what is strange about it.
export const shownPath = (path: string, max = 200) =>
  cleaned(path.slice(0, 4096).replace(UNSEEN_ALL, ch => `<U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}>`), max)

// --- front matter ---------------------------------------------------------------------

export type FrontMatter = { name?: string; description?: string; kind?: string; body: string }

// How far the reader looks: a front matter longer than this is no front matter.
const FM_LINES = 200
const FM_CHARS = 32 * 1024
const FM_LINE = 1000

// A double-quoted value's escapes, read as YAML reads them, so a line break or a hidden
// character written as an escape is one, and the checks on a name see it.
const ESCAPED = /\\(x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)/g
const SIMPLE: Record<string, string> = { n: '\n', r: '\r', t: '\t', '0': '\0', e: '\x1b', a: '\x07', b: '\b', f: '\f', v: '\v', N: '\u0085', L: '\u2028', P: '\u2029', _: '\u00a0' }
function unescape(_: string, code: string): string {
  if (code.length > 1) {
    const n = Number.parseInt(code.slice(1), 16)
    return n <= 0x10ffff ? String.fromCodePoint(n) : ''
  }
  return SIMPLE[code] ?? code
}

// A plain value as written: a quoted one unquoted, a plain one without a trailing comment.
function valueOf(raw: string): string {
  const v = raw.trim()
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(ESCAPED, unescape)
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'")
  const hash = v.indexOf(' #')
  return (hash >= 0 ? v.slice(0, hash) : v).trim()
}

// The note's front matter, read for three keys only: `name`, `description`, and the type
// word (`metadata.type`, or a top-level `type`). Anything it cannot read is left out; a
// front matter that never closes is none, and the whole text is the body. It looks at the
// first 200 lines and 32 KB at most, each line's first 1000 characters, so its time is
// bounded whatever the file holds.
export function frontMatter(text: string): FrontMatter {
  const s = text.startsWith('\uFEFF') ? text.slice(1) : text
  const firstEnd = s.indexOf('\n')
  if ((firstEnd < 0 ? s : s.slice(0, firstEnd)).trimEnd() !== '---') return { body: s }
  const found: Record<string, string> = Object.create(null)
  let at = firstEnd + 1
  let top = ''
  let block: { key: string; lines: string[] } | undefined
  const endBlock = () => {
    if (block !== undefined && !(block.key in found)) found[block.key] = block.lines.join(' ').trim()
    block = undefined
  }
  for (let n = 0; n < FM_LINES && at <= s.length && at < FM_CHARS; n++) {
    const end = s.indexOf('\n', at)
    const lineEnd = end < 0 ? s.length : end
    const line = s.slice(at, Math.min(lineEnd, at + FM_LINE)).replace(/\r$/, '')
    const next = end < 0 ? s.length + 1 : end + 1
    if (line.trimEnd() === '---' || line.trimEnd() === '...') {
      endBlock()
      const { name, description } = found
      const kind = found['metadata.type'] ?? found.type
      return {
        ...(name !== undefined && name !== '' && { name }),
        ...(description !== undefined && description !== '' && { description }),
        ...(kind !== undefined && kind !== '' && { kind }),
        body: s.slice(Math.min(next, s.length)),
      }
    }
    const isIndented = /^[ \t]/.test(line)
    if (block !== undefined && (isIndented || line.trim() === '')) {
      if (block.lines.length < 40) block.lines.push(line.trim())
    } else {
      endBlock()
      const m = isIndented ? /^[ \t]+([A-Za-z][\w-]{0,40}):(?:[ \t]+(.*))?$/.exec(line) : /^([A-Za-z][\w-]{0,40}):(?:[ \t]+(.*))?$/.exec(line)
      if (m !== null) {
        const key = isIndented ? (top === 'metadata' ? `metadata.${m[1]}` : '') : m[1]!
        if (!isIndented) top = m[1]!
        const raw = (m[2] ?? '').trim()
        if (key !== '' && /^[|>][-+]?$/.test(raw)) block = { key, lines: [] }
        else if (key !== '' && raw !== '' && !(key in found)) found[key] = valueOf(raw)
      }
    }
    at = next
  }
  return { body: s }
}

// --- the files and their groups ---------------------------------------------------------

// The engine's labels of where a memory file was loaded from, in the order the pane shows
// them; any other label follows, as the engine spells it.
export const GROUP_ORDER = ['Project', 'Local', 'User', 'Managed', 'AutoMem'] as const
const GROUP_TITLES: Record<string, string> = {
  Project: 'Project',
  Local: 'Local (yours, not checked in)',
  User: 'User (all your projects)',
  Managed: 'Managed (set by your organization)',
  AutoMem: 'Auto memory',
}
export const groupTitle = (label: string) => (Object.hasOwn(GROUP_TITLES, label) ? GROUP_TITLES[label]! : cleaned(label, 40))
export const groupRank = (label: string) => {
  const i = (GROUP_ORDER as readonly string[]).indexOf(label)
  return i < 0 ? GROUP_ORDER.length : i
}

// What a note's row offers: both requests for an auto-memory note, the update request for
// a file of the project, the person's own or the local one, nothing for a managed file or
// one of a label the plugin does not know.
export type Offer = 'both' | 'update' | 'none'
export function offerOf(label: string): Offer {
  if (label === 'AutoMem') return 'both'
  return label === 'Project' || label === 'Local' || label === 'User' ? 'update' : 'none'
}

// A path spelt the Windows way (a drive), where `\\` and `/` both separate; any other
// path is split on `/` alone, so a file named `x\\MEMORY.md` is one name there.
const isWindowsPath = (path: string) => /^[A-Za-z]:[\\/]/.test(path)
const lastSeparator = (path: string) => (isWindowsPath(path) ? Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) : path.lastIndexOf('/'))

// The last part of a path.
export function baseName(path: string): string {
  return path.slice(lastSeparator(path) + 1)
}

// The folder of a path, without its last separator; '' when it has none.
export function folderOf(path: string): string {
  const at = lastSeparator(path)
  return at < 0 ? '' : path.slice(0, at)
}

// The separator a path is spelt with.
export const separatorOf = (path: string) => (isWindowsPath(path) && path.lastIndexOf('\\') > path.lastIndexOf('/') ? '\\' : '/')

// Whether two paths name the same place: a Windows path in any case.
export const samePath = (a: string, b: string) => (isWindowsPath(a) ? a.toLowerCase() === b.toLowerCase() : a === b)

export const isAbsolute = (path: string) => path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)

// A path made short for the eye: below the project, from there; below the home folder,
// from `~`; else whole. For drawing only.
export function shortPath(path: string, root: string, home: string): string {
  const under = (dir: string) => {
    const d = dir.replace(/[\\/]+$/, '')
    return d !== '' && (path.startsWith(`${d}/`) || (isWindowsPath(path) && path.startsWith(`${d}\\`))) ? path.slice(d.length + 1) : undefined
  }
  const inRoot = root !== '' ? under(root) : undefined
  if (inRoot !== undefined) return inRoot
  const inHome = home !== '' ? under(home) : undefined
  return inHome !== undefined ? `~/${inHome}` : path
}

// Tokens as the pane shows them: `0.4k`, `12k`; an estimate marked `~`.
export function sizeLabel(tokens: number, isEstimate = false): string {
  const t = Math.max(0, Math.round(tokens))
  const k = t >= 100_000 ? `${Math.round(t / 1000)}k` : `${(t > 0 && t < 100 ? 0.1 : Math.round(t / 100) / 10).toFixed(1)}k`
  return isEstimate ? `~${k}` : k
}

// About how many tokens a file of this many bytes is.
export const estimateTokens = (bytes: number) => Math.ceil(bytes / 4)

// A modified time as a plain date, UTC.
export const dateOf = (ms: number) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : 'unknown date')

// The lines of a text, at most `max` of them, and how many lines it has in all; linear.
export function linesOf(text: string, max: number): { lines: string[]; total: number } {
  const lines: string[] = []
  let at = 0
  let total = 0
  while (at <= text.length) {
    const end = text.indexOf('\n', at)
    const stop = end < 0 ? text.length : end
    if (lines.length < max) lines.push(text.slice(at, Math.min(stop, at + 4000)))
    total++
    if (end < 0) break
    at = end + 1
  }
  // a final line break ends the last line, it does not start an empty one
  if (total > 1 && text.endsWith('\n')) {
    total--
    if (lines.length > total) lines.pop()
  }
  return { lines, total }
}

// What the filter looks in: the name, the description and the text, any case.
export function matches(hay: string, filter: string): boolean {
  const f = filter.trim().toLowerCase()
  return f === '' || hay.includes(f)
}

// --- the index --------------------------------------------------------------------------

// The note file names the index links to, in order: every `](name.md)` whose target is a
// plain file name in the index's own folder. A link anywhere else (a sub-folder, a parent,
// a web address) is no note of this folder and is left out. Nothing here is ever opened:
// the names are only compared with the folder's own listing.
export function indexLinks(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const { lines } = linesOf(text.slice(0, 256 * 1024), 5000)
  for (const line of lines) {
    const l = line.slice(0, 2000)
    let at = l.indexOf('](')
    while (at >= 0) {
      const close = l.indexOf(')', at + 2)
      if (close < 0) break
      let target = l.slice(at + 2, close).trim()
      const hash = target.indexOf('#')
      if (hash >= 0) target = target.slice(0, hash)
      if (target.startsWith('./')) target = target.slice(2)
      if (/^[^/\\:<>"()[\]]{1,255}\.md$/i.test(target) && !target.startsWith('.') && !seen.has(target)) {
        seen.add(target)
        out.push(target)
      }
      at = l.indexOf('](', close + 1)
    }
  }
  return out
}

// What disagrees between the index and its folder: names the index links to that are not
// in the folder, and note files with no line in the index.
export function indexIssues(links: readonly string[], noteNames: readonly string[], folderNames: readonly string[]): { missing: string[]; unlinked: Set<string> } {
  const inFolder = new Set(folderNames)
  const linked = new Set(links)
  return {
    missing: links.filter(name => !inFolder.has(name)),
    unlinked: new Set(noteNames.filter(name => !linked.has(name))),
  }
}

export const ISSUE = {
  unlinked: 'no line for it in MEMORY.md',
  missing: 'MEMORY.md links to it, but there is no such file',
}

// --- the two requests --------------------------------------------------------------------

// Ordinary text, the only text a request carries besides its own fixed words: letters and
// digits of any script, a combining mark (at most two in a row) right after a letter, a
// single-code-point emoji, the ASCII space (never two in a row, never at either end) and
// - _ . , : ; ' & + # ! ? %. So no control, format or line character, no quotation mark
// of any kind, no bracket, no `@` (Claude Code reads `@name` as a file to attach), no
// blank-looking letter (the Hangul fillers, Khmer's silent vowels, the modifier letters,
// some of which look like quotes), no variation selector, no emoji sequence and no tag
// character.
const ORDINARY = /^(?:[\p{L}\p{Nd} \-_.,:;'&+#!?%]|(?<=[\p{L}\p{Mn}\p{Mc}])[\p{Mn}\p{Mc}]|(?=\p{So})\p{Extended_Pictographic})*$/u
const NOT_ORDINARY = /[\u02b0-\u02ff\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u3164\uffa0\ufe00-\ufe0f\u{e0100}-\u{e01ef}]|[\p{Mn}\p{Mc}]{3}|  /u

// The longest name, and the longest part of a path, a request carries; the longest path.
export const MAX_FILL_NAME = 80
const MAX_PATH_PART = 255
export const MAX_FILL_PATH = 1024

const isOrdinaryText = (text: string, max: number) => {
  const n = Array.from(text.slice(0, max * 2 + 2)).length
  return n >= 1 && n <= max && text === text.trim() && ORDINARY.test(text) && !NOT_ORDINARY.test(text)
}

// A name a request may carry: a note's front-matter name, trimmed, or a file's base name.
export const isOrdinaryName = (text: string) => isOrdinaryText(text, MAX_FILL_NAME)

// A path a request may carry: every part ordinary and none `.` or `..`, split on the
// path's own separator; a leading root, `~` or drive (`C:`) aside.
export function isOrdinaryPath(path: string): boolean {
  if (path === '' || path.length > MAX_FILL_PATH) return false
  const isWindows = isWindowsPath(path)
  const parts = isWindows ? path.split(/[\\/]/) : path.split('/')
  return parts.every(
    (part, i) => (i === 0 && (part === '' || part === '~' || (isWindows && /^[A-Za-z]:$/.test(part)))) || (part !== '.' && part !== '..' && isOrdinaryText(part, MAX_PATH_PART)),
  )
}

// What a request names: the note's own name when it is ordinary, else the file's base
// name; the file's base name, which is unique in its folder; and the path when it is
// ordinary. Undefined when the base name is not ordinary: such a file gets no request.
// `isTwin`: another listed file of its group has the same base name, in any case.
export type Target = { name: string; base: string; path?: string; group?: string; isTwin?: boolean }
export function targetOf(name: string | undefined, path: string, label?: string): Target | undefined {
  const base = baseName(path)
  if (!isOrdinaryName(base)) return undefined
  const n = (name ?? '').trim()
  const group = label !== undefined && Object.hasOwn(FILL_GROUPS, label) ? FILL_GROUPS[label] : undefined
  return { name: isOrdinaryName(n) ? n : base, base, ...(isOrdinaryPath(path) && { path }), ...(group !== undefined && { group }) }
}

// The group a request names for a file that is not an auto-memory note: fixed words.
const FILL_GROUPS: Record<string, string> = { Project: 'project', Local: 'local', User: 'user' }

// Where the file is, in a request: its path where the engine says memory paths may be
// shown and the path is ordinary; else its group, for a file that has one; else its base
// name, unless the name already is it.
const carriesPath = (t: Target, showsPaths: boolean) => showsPaths && t.path !== undefined
const whereOf = (t: Target, showsPaths: boolean) =>
  carriesPath(t, showsPaths) ? ` (${t.path})` : t.group !== undefined ? ` (${t.group})` : t.name === t.base ? '' : ` (file ${t.base})`

// The two sentences. Fixed words; only the checked name, base name and path go into them.
// A file with a group is a CLAUDE.md or rule file: a memory file, not a note.
export const updateFill = (t: Target, showsPaths: boolean) => `Update the memory ${t.group !== undefined ? 'file' : 'note'} "${t.name}"${whereOf(t, showsPaths)}: `
export const removeFill = (t: Target, showsPaths: boolean) => `Remove the memory note "${t.name}"${whereOf(t, showsPaths)} and its line in MEMORY.md.`

// What the two audit buttons put into the box: fixed texts, with no name or path in them.
export const AUDIT_FILL = {
  instructions: '/claude-api prompt-audit',
  notes:
    'Review the auto-memory notes for this project: find outdated, duplicate or contradictory ones, ' +
    'and notes missing from MEMORY.md. Show me the list and change nothing until I approve.',
}

// Two names a person reads as one: compatibility-normalised (NFKC: composed and decomposed
// accents, ligatures, full-width letters) and in any case, folded in full: lower, upper
// and lower again joins final and other sigma, ß and ss (ẞ too), dotless ı and i, and
// the dotted İ, whose lower case is i and a combining dot, is joined with i as well.
export const twinKey = (name: string) =>
  name.normalize('NFKC').toLowerCase().toUpperCase().toLowerCase().normalize('NFKC').replace(/i\u0307/g, 'i')

// Whether another of `paths` (the files of the same group, or every entry of the same
// folder) has a base name read as this file's.
export const hasTwin = (path: string, paths: readonly string[]) => {
  const key = twinKey(baseName(path))
  return paths.some(other => !samePath(other, path) && twinKey(baseName(other)) === key)
}

// A request that would not tell its file from another of the same name in its group: it
// carries no path, and a twin is listed. Such a request is never made.
export const isAmbiguous = (t: Target, showsPaths: boolean) => t.isTwin === true && !carriesPath(t, showsPaths)
