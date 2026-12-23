import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Pane, View } from '../types'
import { NO_REQUEST, memoOf } from './memo'
import type { Memo, Row } from './memo'
import { AUDIT_FILL, ISSUE, bodyLine, hasTwin, isAmbiguous, linesOf, matches, removeFill, updateFill } from './notes'
import { READ_CAP, pressedNow, readMemory } from './reader'
import {
  MOVE_LABELS,
  REMOVE_LABELS,
  REPLACE_NO,
  REPLACE_QUESTION,
  REPLACE_YES,
  RESTART_NOTE,
  cacheDirOf,
  fillRefusedToast,
  legacyBand,
  legacyCopies,
  legacyMarkdown,
  legacyToast,
  moveSteps,
  removeSteps,
  sourceOf,
  stoppedBand,
  stoppedMarkdown,
  stoppedToast,
} from './source-check'
import type { LegacyCopy, ScopeSettings, Source } from './source-check'

// VeroMemo - Mind the memory.
// See the memory files Claude Code loaded and the notes it reads on demand, and ask Claude to update or remove one.
//
// This module is the part every Vero plugin shares: the source check and its stopped
// mode, the command, the band above the prompt. Add your hooks below "the plugin's own
// hooks"; every one of them starts with `if (isStopped(v)) return next(e)`.

const PLUGIN = 'vero-memo'
const DISPLAY = 'VeroMemo'
// What the move leaves in place, for the stopped message: a phrase such as
// "VeroMemo's cache lives in ~/.cache/vero-memo". `undefined` when the plugin keeps nothing.
const KEEPS: string | undefined = undefined

const TOAST = {
  error: 'VeroMemo could not do that.',
  unreadable: 'VeroMemo could not read the list of memory files.',
  paused: 'VeroMemo is paused: see the band above the prompt.',
}

// Where a command run comes from when the person ran it: their Enter, Remote Control, the
// SDK host.
const OWN_ORIGINS: readonly (string | undefined)[] = ['composer', 'bridge', 'sdk']

const INITIAL: View = { source: { kind: 'dev' } }
const view = atom({ plugin: 'vero-memo', key: 'view' } as const, INITIAL)

// A new session or turn starts from nothing, except where this copy came from: that is
// re-read, never forgotten.
const reset = ($: EngineInterface) => update($, view, cur => ({ ...INITIAL, source: cur.source, legacy: cur.legacy }))

// --- the source check -------------------------------------------------------------------
// VeroMemo works only when installed from VeroPlugins (the `vero-plugins` marketplace) or
// loaded as a development copy. A copy from any other marketplace is stopped: every hook
// passes through, and the band above the prompt holds the commands that move it. A home
// copy beside an older copy of itself (enabled in the settings under another marketplace)
// stops too, so two copies never act together.

async function checkSource($: EngineInterface): Promise<{ source: Source; legacy?: LegacyCopy }> {
  try {
    let root = $.plugin.root
    let source = sourceOf(root)
    if (source.kind === 'dev') {
      // the test seam: only a development copy consults it, so no installed copy can opt out
      const testRoot = await $.env.get('VERO_TEST_ROOT')
      if (testRoot) source = sourceOf((root = testRoot))
    }
    if (source.kind !== 'home') return { source }
    const sources: ScopeSettings[] = []
    for (const scope of ['user', 'project', 'local'] as const) {
      sources.push({ scope, settings: await $.settings.read({ source: scope }).catch(() => undefined) })
    }
    // an old copy counts only when its install folder exists: a settings line alone never pauses
    for (const legacy of legacyCopies(PLUGIN, sources)) {
      const dir = cacheDirOf(root, legacy.marketplace, PLUGIN)
      if (dir !== undefined && (await $.fs.exists(dir).catch(() => false))) return { source, legacy }
    }
    return { source }
  } catch {
    return { source: { kind: 'dev' } }
  }
}

const isStopped = (v: View) => v.source.kind === 'foreign' || v.legacy !== undefined

// While a copy works, its source is re-read at most this often: another copy appearing
// beside it mid-session is rare, and the band tells the person to restart anyway. A
// stopped copy re-reads on every turn, so the old copy's removal is seen at the next Enter.
const RECHECK_MS = 10_000
let checkedAt = -Infinity

async function refreshSource($: EngineInterface, isForced: boolean): Promise<{ source: Source; legacy?: LegacyCopy }> {
  const v = await read($, view)
  const now = await $.clock.now()
  if (!isForced && !isStopped(v) && now - checkedAt < RECHECK_MS) return { source: v.source, legacy: v.legacy }
  checkedAt = now
  return checkSource($)
}

// The stopped message: the command's answer.
function stoppedMessage(v: View): string {
  if (v.legacy !== undefined) return legacyMarkdown(DISPLAY, PLUGIN, v.legacy)
  return stoppedMarkdown(DISPLAY, PLUGIN, v.source.kind === 'foreign' ? v.source.marketplace : '', KEEPS)
}

// Puts one move command into the prompt box, for the person to press Enter on. A draft
// already there is never overwritten without asking.
async function fillCommand($: EngineInterface, command: string, isConfirmed = false) {
  if (!isConfirmed) {
    const { text } = await $.prompt.read()
    if (text.trim() !== '' && text !== command) {
      await update($, view, cur => ({ ...cur, confirmingFill: command }))
      return
    }
  }
  await update($, view, cur => ({ ...cur, confirmingFill: undefined }))
  const filled = await $.prompt.fill({ text: command, mode: 'replace' })
  if (!filled.isFilled) $.ui.toast(fillRefusedToast(DISPLAY))
}

// Every press runs through here, so a failure is a toast rather than an unhandled
// rejection.
const pressed = ($: EngineInterface, work: () => Promise<unknown>) => () => {
  void work().catch(() => $.ui.toast(TOAST.error))
}


// --- the pane -----------------------------------------------------------------------------

const PANE = 'vero-memo'
// Every key the pane draws starts with the plugin's key, so no two plugins' keys clash.
const KEY = 'vero-memo-'
const TITLE = 'VeroMemo'
const EMPTY_PANE: Pane = { filter: '', loads: 0 }
const pane = atom({ plugin: 'vero-memo', key: 'pane' } as const, EMPTY_PANE)
// How many lines of an open note show at first, and after "show more"; each line's
// characters at most.
const FIRST_LINES = 40
const MAX_LINES = 400
const LINE_CHARS = 400

// The files as last read, and the reading they came from (`loads`): a filter keystroke,
// a row opened or a redraw only draws them again. A drawing may not write state, so this
// lives in the module; a /clear forgets it with the pane's state.
// A reading that failed is not kept: the next drawing tries again.
let cached: { loads: number; memo: Promise<Memo> } | undefined
function memoFor($: EngineInterface, loads: number): Promise<Memo> {
  if (cached?.loads !== loads) {
    const entry = { loads, memo: readMemory($).then(memoOf) }
    cached = entry
    entry.memo.catch(() => {
      if (cached === entry) cached = undefined
    })
  }
  return cached.memo
}

// Read again: the next drawing reads the files.
const reload = ($: EngineInterface) => update($, pane, cur => ({ ...cur, confirming: undefined, confirmingAudit: undefined, loads: cur.loads + 1 }))

async function openPane($: EngineInterface) {
  await update($, pane, cur => ({ filter: '', loads: cur.loads + 1 }))
  return $.ui.open({ id: PANE, title: TITLE, focus: true, closeOnEscape: true })
}

type Asked = NonNullable<Pane['confirming']>

// Puts a request into the prompt box for the person to finish or send, its sentence made
// now, from the engine's answers now (`pressedNow()`): Remote Control may have connected,
// and a file of the same name may have been loaded or written, since the files were read.
// A failed answer hides the paths and counts the file as a twin. When paths showed at the
// reading and may not now, the pane reads again so it hides them too. A draft already
// there is never overwritten without asking. Filled, the pane closes, so the prompt has
// the keys at once.
async function ask($: EngineInterface, asked: Asked, wasShown: boolean, isConfirmed = false) {
  const { what, file, label, ...drawn } = asked
  const now = await pressedNow($, file, label).catch(() => ({ showsPaths: false, paths: undefined }))
  const showsPaths = now.showsPaths
  if (wasShown && !showsPaths) await update($, pane, cur => ({ ...cur, loads: cur.loads + 1 }))
  const target = { ...drawn, isTwin: now.paths === undefined || hasTwin(file, now.paths) }
  if (isAmbiguous(target, showsPaths)) {
    await update($, pane, cur => ({ ...cur, confirming: undefined }))
    $.ui.toast(NO_REQUEST.twin)
    return
  }
  const text = what === 'update' ? updateFill(target, showsPaths) : removeFill(target, showsPaths)
  if (!isConfirmed) {
    const box = await $.prompt.read()
    if (box.text.trim() !== '' && box.text !== text) {
      await update($, pane, cur => ({ ...cur, confirming: asked, confirmingAudit: undefined }))
      return
    }
  }
  await update($, pane, cur => ({ ...cur, confirming: undefined }))
  await fillAndClose($, text)
}

// Puts an audit's fixed text into the prompt box, a draft asked about first as in `ask()`.
async function askAudit($: EngineInterface, what: keyof typeof AUDIT_FILL, isConfirmed = false) {
  const text = AUDIT_FILL[what]
  if (!isConfirmed) {
    const box = await $.prompt.read()
    if (box.text.trim() !== '' && box.text !== text) {
      await update($, pane, cur => ({ ...cur, confirming: undefined, confirmingAudit: what }))
      return
    }
  }
  await update($, pane, cur => ({ ...cur, confirmingAudit: undefined }))
  await fillAndClose($, text)
}

async function fillAndClose($: EngineInterface, text: string) {
  const filled = await $.prompt.fill({ text, mode: 'replace' })
  if (!filled.isFilled) {
    $.ui.toast(fillRefusedToast(DISPLAY))
    return
  }
  await $.ui.close({ id: PANE })
}

// What `/vero-memo` answers while the plugin works: the name, the slogan, what it does.
function statusText(): string {
  return [
    '**VeroMemo** - *Mind the memory.*',
    '',
    'See the memory files Claude Code loaded and the notes it reads on demand, and ask Claude to update or remove one.',
    '',
    'The pane lists the memory files this conversation carries (CLAUDE.md files, rules, the auto-memory ' +
      'index MEMORY.md) with their size in tokens, and the auto-memory notes Claude reads when it needs them. ' +
      'Press a row to read it. **ask Claude to update**, **ask Claude to remove** and the two **audit** buttons ' +
      'only write a request into your prompt box: nothing changes until you send it and approve what Claude does. VeroMemo itself ' +
      'changes no file. Esc closes the pane.',
  ].join('\n')
}

export const register: Register = on => {
  // Each step fails quiet: the session starts whatever happens here.
  on('session.start', async ($, e, next) => {
    const { source, legacy } = await refreshSource($, true).catch(() => ({ source: INITIAL.source, legacy: undefined }))
    await update($, view, () => ({ ...INITIAL, source, legacy })).catch(() => undefined)
    await $.command
      .register({
        name: 'vero-memo',
        description: 'VeroMemo: opens the list of the memory files and notes of this session; describes the plugin',
      })
      .catch(() => undefined)
    // stopped: the command answers, the band says how to move; nothing else happens
    if (legacy !== undefined) $.ui.toast(legacyToast(DISPLAY, legacy), { timeoutMs: 8000 })
    else if (source.kind === 'foreign') $.ui.toast(stoppedToast(DISPLAY, source.marketplace), { timeoutMs: 8000 })
    return next(e)
  })

  // A /clear ends the conversation with no session.start after it, and the plugin goes
  // on: reset only what belongs to the conversation, keep what a later hook needs (the
  // source). An open pane reads the new conversation's memory files, its filter and open
  // note cleared.
  on('session.end', async ($, e, next) => {
    const done = await next(e)
    await reset($).catch(() => undefined)
    const v = await read($, view).catch(() => INITIAL)
    if (!isStopped(v)) {
      cached = undefined
      await update($, pane, cur => ({ ...EMPTY_PANE, loads: cur.loads + 1 })).catch(() => undefined)
    }
    return done
  })

  // The source is read again each turn: an install or uninstall mid-session is picked up
  // here (every turn while stopped, at most every 10 s while working).
  on('turn.start', async ($, e, next) => {
    try {
      const { source, legacy } = await refreshSource($, false)
      // written only when it changed
      const fresh: View = { ...INITIAL, source, legacy }
      if (JSON.stringify(await read($, view)) !== JSON.stringify(fresh)) await update($, view, () => fresh)
    } catch {
      // the turn starts whatever happens here
    }
    return next(e)
  })

  // The pane opens only for the person's own command; run by another plugin or anything
  // else, the command only answers.
  on('command.run', { command: 'vero-memo' }, async ($, e) => {
    const v = await read($, view)
    if (isStopped(v)) return { text: stoppedMessage(v) }
    if (OWN_ORIGINS.includes(e.origin?.kind)) await openPane($).catch(() => $.ui.toast(TOAST.error))
    return { text: statusText() }
  }).catch(() => ({ text: TOAST.error }))

  // The band above the prompt: nothing, unless this copy is stopped. Then the reason and
  // the buttons that put the move commands into the prompt box, with what the plugins
  // beneath drew kept under it. No ×: the row stays until the copy is moved.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const v = await read($, view)
    if (e.props.hasSurvey || !isStopped(v)) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const below = await next(e)
    const legacy = v.legacy
    const marketplace = v.source.kind === 'foreign' ? v.source.marketplace : ''
    const fill = (command: string, isConfirmed = false) => pressed($, () => fillCommand($, command, isConfirmed))

    const buttons =
      v.confirmingFill !== undefined ? (
        <Box flexDirection="row" gap={1}>
          <Text>{REPLACE_QUESTION}</Text>
          <Button key="vero-memo-move:replace" variant="primary" onPress={fill(v.confirmingFill, true)}>
            {REPLACE_YES}
          </Button>
          <Button key="vero-memo-move:cancel" onPress={pressed($, () => update($, view, cur => ({ ...cur, confirmingFill: undefined })))}>
            {REPLACE_NO}
          </Button>
        </Box>
      ) : legacy !== undefined ? (
        <Box flexDirection="row" gap={2}>
          {removeSteps(PLUGIN, legacy).map((command, i) => (
            <Button key={`vero-memo-move:remove-${i + 1}`} onPress={fill(command)}>
              {REMOVE_LABELS[i]}
            </Button>
          ))}
          <Text dimColor>{RESTART_NOTE}</Text>
        </Box>
      ) : (
        <Box flexDirection="row" gap={2}>
          {moveSteps(PLUGIN, marketplace).map((command, i) => (
            <Button key={`vero-memo-move:${i + 1}`} onPress={fill(command)}>
              {MOVE_LABELS[i]}
            </Button>
          ))}
          <Text dimColor>{RESTART_NOTE}</Text>
        </Box>
      )

    return (
      <Box flexDirection="column">
        <Text>{legacy !== undefined ? legacyBand(DISPLAY, legacy) : stoppedBand(DISPLAY, marketplace)}</Text>
        {buttons}
        {below}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // --- the plugin's own hooks ----------------------------------------------------------

  // A finished turn may have changed a note (Claude edits them): an open pane reads the
  // files again. Nothing is read while the pane is closed.
  on('turn.complete', async ($, e, next) => {
    const v = await read($, view)
    if (isStopped(v)) return next(e)
    const done = await next(e)
    if (e.agentId === undefined) {
      try {
        if ((await $.ui.panes()).some(one => one.id === PANE)) await update($, pane, cur => ({ ...cur, loads: cur.loads + 1 }))
      } catch {
        // the turn ends whatever happens here
      }
    }
    return done
  }).catch(($, e, next) => next(e))

  // The pane: the count and the tokens, the filter, the files grouped by where they were
  // loaded from, one note open at a time with its two requests, and reload. The files are
  // read only when `loads` changed; a filter keystroke only filters. A reading that fails
  // is one dim line, never a blank pane.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    const v = await read($, view)
    if (isStopped(v)) return <Text dimColor>{TOAST.paused}</Text>
    const p = await read($, pane)
    const memo = await memoFor($, p.loads)
    const isFiltered = p.filter.trim() !== ''
    const groups = memo.groups
      .map(g => ({ ...g, rows: g.rows.filter(row => matches(row.hay, p.filter)), missing: g.missing.filter(name => matches(name.toLowerCase(), p.filter)) }))
      .filter(g => !isFiltered || g.rows.length > 0 || g.missing.length > 0)
    const toggle = (path: string) =>
      pressed($, () => update($, pane, cur => ({ ...cur, expanded: cur.expanded === path ? undefined : path, isFull: false, confirming: undefined })))
    const request = (row: Row, what: 'update' | 'remove') => pressed($, async () => row.target !== undefined && ask($, { what, ...row.target, file: row.path, label: row.label }, memo.showsPaths))

    const opened = (row: Row) => {
      const body = (row.body ?? '').replace(/^(?:[ \t]*\r?\n)+/, '')
      const { lines, total } = linesOf(body, p.isFull ? MAX_LINES : FIRST_LINES)
      const left = total - lines.length
      return (
        <Box key={`${KEY}open-${row.id}`} flexDirection="column" paddingLeft={2}>
          {row.reason !== undefined ? (
            <Text dimColor>{row.reason}</Text>
          ) : (
            lines.map((line, i) => (
              <Box key={`${KEY}line-${row.id}-${i}`}>
                <Text wrap="wrap">{bodyLine(line, LINE_CHARS) || ' '}</Text>
              </Box>
            ))
          )}
          {row.reason === undefined && left > 0 && !p.isFull && (
            <Button key={`${KEY}more`} onPress={pressed($, () => update($, pane, cur => ({ ...cur, isFull: true })))}>
              show more
            </Button>
          )}
          {row.reason === undefined && left > 0 && p.isFull && <Text dimColor>{`… ${left} more lines not shown here`}</Text>}
          {row.isCut && <Text dimColor>{`Only the first ${READ_CAP / 1024} KB of this file is read.`}</Text>}
          <Text dimColor>{row.stamp}</Text>
          {p.confirming !== undefined ? (
            <Box flexDirection="row" gap={1}>
              <Text>{REPLACE_QUESTION}</Text>
              <Button key={`${KEY}replace`} variant="primary" onPress={pressed($, () => ask($, p.confirming!, memo.showsPaths, true))}>
                {REPLACE_YES}
              </Button>
              <Button key={`${KEY}cancel`} onPress={pressed($, () => update($, pane, cur => ({ ...cur, confirming: undefined })))}>
                {REPLACE_NO}
              </Button>
            </Box>
          ) : row.noRequest !== undefined ? (
            <Text dimColor>{row.noRequest}</Text>
          ) : (
            row.offer !== 'none' && (
              <Box flexDirection="row" gap={1}>
                <Button key={`${KEY}update`} onPress={request(row, 'update')}>
                  ask Claude to update
                </Button>
                {row.offer === 'both' && (
                  <Button key={`${KEY}remove`} onPress={request(row, 'remove')}>
                    ask Claude to remove
                  </Button>
                )}
              </Box>
            )
          )}
        </Box>
      )
    }

    const rowOf = (row: Row) => {
      const isOpen = p.expanded === row.path
      const tail = [row.kind, row.description, `${row.size}${row.isLoaded ? '' : ' on demand'}`, ...(row.reason !== undefined ? ['not read'] : []), ...(row.isCut ? ['cut'] : [])]
        .filter(part => part !== '')
        .join(' · ')
      return (
        <Box key={`${KEY}note-${row.id}`} flexDirection="column">
          <Button key={`${KEY}row-${row.id}`} plain onPress={toggle(row.path)}>
            {`${isOpen ? '▾' : '▸'} ${row.title} `}
            <Text dimColor>{tail}</Text>
          </Button>
          {row.issue !== undefined && <Text dimColor>{`  ! ${row.issue}`}</Text>}
          {isOpen && opened(row)}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Text bold>{memo.header}</Text>
        {'Input' in table && (
          <table.Input
            key={`${KEY}filter`}
            placeholder="type to filter names, descriptions and text"
            value={p.filter}
            submitLabel="filter"
            autoFocus
            onInput={value => void update($, pane, cur => ({ ...cur, filter: value })).catch(() => $.ui.toast(TOAST.error))}
            onSubmit={() => undefined}
          />
        )}
        {memo.isEmpty && <Text dimColor>This session carries no memory files.</Text>}
        {!memo.isEmpty && isFiltered && groups.length === 0 && <Text dimColor>Nothing matches.</Text>}
        {groups.map((g, gi) => (
          <Box key={`${KEY}group-${gi}`} flexDirection="column" marginTop={1}>
            <Text bold>{g.title}</Text>
            {g.note !== undefined && <Text dimColor>{g.note}</Text>}
            {g.reason !== undefined && <Text dimColor>{g.reason}</Text>}
            {g.rows.map(rowOf)}
            {g.missing.map((name, i) => (
              <Box key={`${KEY}missing-${gi}-${i}`}>
                <Text dimColor>{`  ! ${name}: ${ISSUE.missing}`}</Text>
              </Box>
            ))}
            {g.more > 0 && <Text dimColor>{`and ${g.more} more files VeroMemo does not list`}</Text>}
          </Box>
        ))}
        <Box marginTop={1}>
          <Button key={`${KEY}reload`} onPress={pressed($, () => reload($))}>
            ↻ reload
          </Button>
        </Box>
        {p.confirmingAudit !== undefined ? (
          <Box flexDirection="row" gap={1} marginTop={1}>
            <Text>{REPLACE_QUESTION}</Text>
            <Button key={`${KEY}audit-replace`} variant="primary" onPress={pressed($, () => askAudit($, p.confirmingAudit!, true))}>
              {REPLACE_YES}
            </Button>
            <Button key={`${KEY}audit-cancel`} onPress={pressed($, () => update($, pane, cur => ({ ...cur, confirmingAudit: undefined })))}>
              {REPLACE_NO}
            </Button>
          </Box>
        ) : (
          <Box flexDirection="column" marginTop={1}>
            <Box>
              <Button key={`${KEY}audit-instructions`} onPress={pressed($, () => askAudit($, 'instructions'))}>
                ask Claude to audit instructions
              </Button>
            </Box>
            {memo.groups.some(g => g.label === 'AutoMem' && g.rows.length > 0) && (
              <Box>
                <Button key={`${KEY}audit-notes`} onPress={pressed($, () => askAudit($, 'notes'))}>
                  ask Claude to audit memory notes
                </Button>
              </Box>
            )}
          </Box>
        )}
      </Box>
    )
  }).catch(($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Text dimColor>{TOAST.unreadable}</Text>
        <Button key={`${KEY}reload`} onPress={pressed($, () => reload($).then(() => $.ui.invalidate('ui.render')))}>
          ↻ reload
        </Button>
      </Box>
    )
  })
}
