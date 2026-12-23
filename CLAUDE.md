# VeroMemo - working notes

Context for continuing work on this repository. The current version is whatever
`plugins/vero-memo/.claude-plugin/plugin.json` says; no other file states one. The
plugin's name is always written **VeroMemo** (display) or `vero-memo` (key); the slogan
is *Mind the memory.*

## Working rules

- **A question gets an answer, nothing else.** When the owner asks for information -
  "how does X work", "what about Y", "why is Z" - reply with the information and change
  no files. Do not edit, stage, create or delete anything as a side effect of answering.
- **Ask before changing anything that was not asked for.** If you spot something worth
  changing - wrong documentation, a bug, a stale reference, an obvious improvement - say
  what it is and why it should change, then wait for a yes. Noticing a problem while
  doing something else is a reason to report it, not a licence to fix it. Approval for
  one change never extends to the next thing you notice.
- **Never stage or commit.** Do not run `git add`, `git commit`, `git push`, `git tag`,
  `git rebase` or anything else that writes the index or history - not even when the work
  is finished and the change is obviously correct. Editing files is fine; staging and
  committing are the repo owner's call, always.
- **Finish with a really short commit description.** When an implementation is done, hand
  back a one-line commit message for the owner to use. One line, no body, no explanation
  wrapped around it.
- **Documentation describes the plugin as it is, not its history.** No "was decided",
  "replaced", "earlier design" or similar in any published file; a section that moves a
  user from an older release is the one exception.

## What this is

A Claude Code plugin - a **mod**: one TypeScript hooks module - that shows the memory files Claude Code loaded and the notes it reads on demand, and lets the person ask Claude to update or remove one.

`/vero-memo` opens a pane listing the memory files the conversation carries (CLAUDE.md
files, rules files, the auto-memory index `MEMORY.md`) and the auto-memory notes in the
index's folder, grouped by where they were loaded from; a row opens in place to the note's
text, and two buttons put a fixed request (**ask Claude to update**, **ask Claude to
remove**) into the prompt box. It only reads: it writes no file, runs nothing, keeps
nothing, and its one effect outside its pane is `$.prompt.fill` on a button the person
pressed. Every change goes through Claude Code, after the person sends the request.

Repository `GomelHawk/VeroMemo`, plugin `vero-memo`, display name `VeroMemo`, command
`/vero-memo`, MIT. English only, by the owner's decision. Installed only from
[VeroPlugins](https://github.com/GomelHawk/VeroPlugins) (marketplace `vero-plugins`), the
one catalog for every Vero plugin; that repository's CLAUDE.md has the catalog rules and
the canonical source check, and its STANDARD.md the rules every Vero plugin follows.

## Repository layout

```
VeroMemo/                                      the plugin's repository (the catalog is VeroPlugins)
├── .gitattributes                          * text=auto eol=lf
├── .github/workflows/ci.yml                manifests + plugin test, shell lint, smoke, endings
├── .github/workflows/release.yml           a v* tag tells VeroPlugins' CI to re-check the entry
├── .github/dependabot.yml                  watches the CI actions; there are no deps
├── assets/                                 logo.png (1024×1024), horizontal-logo.png (1024×368)
├── tests/smoke.sh                          repo invariants: bash + grep + python3
├── install.sh / uninstall.sh               (--scope project|local DIR for a project)
├── CLAUDE.md                               this file
├── CONTRIBUTING.md                         testing, CI, publishing: for maintainers
├── README.md                               user-facing docs; byte-identical copy in the plugin
└── plugins/vero-memo/                         the plugin, name "vero-memo"
    ├── .claude-plugin/plugin.json          manifest: version, userConfig, "types" contract
    ├── hooks/hooks.json                    { "modules": ["./register.tsx"] }, nothing else
    ├── hooks/register.tsx                  the mod: the source check, /vero-memo, the band, the pane
    ├── hooks/reader.ts                     the only file-system access: stat, read, the one folder listing
    ├── hooks/memo.ts                       pure: what was read -> the groups and rows the pane draws
    ├── hooks/notes.ts                      pure: cleaning, front matter, groups, the index check, the requests
    ├── hooks/source-check.ts               the shared source check: a byte-identical copy of VeroPlugins/shared/hooks/
    ├── types/index.d.ts                    $.state contract: PluginState['vero-memo']
    ├── tests/notes.test.ts                 the pure tables, memo.ts included
    ├── tests/pane.test.tsx                 the pane on both surfaces, from fake memory files
    ├── tests/stopped.test.tsx              `claude plugin test`: stopped mode on both surfaces
    └── tests/source-check.test.ts          the source check's table: a copy of VeroPlugins/shared/tests/
```

## How it works

**The command.** `/vero-memo`, registered in `session.start`, answers `command.run` with
`{ text }` (the name, the slogan, what the pane does, that VeroMemo changes no file) and,
only when the run came from the person (`e.origin.kind` in `OWN_ORIGINS`: `composer`,
`bridge`, `sdk`), opens the pane (`$.ui.open`, `focus`, `closeOnEscape`), its filter
cleared and `pane.loads` bumped so it reads afresh; run by another plugin or anything else,
it only answers. There is no typed trigger and no option.

**Where the files come from.** `readMemory()` in `hooks/reader.ts` asks
`$.session.usage({ breakdown: 'summary' })`: `context.breakdown.memoryFiles`
(`{ path, type, tokens }`, `type` one of `Project`, `Local`, `User`, `Managed`,
`AutoMem`) is what the conversation carries, estimated locally (`summary` sends no
request; `full` would send one per memory file). The `AutoMem` entry is one file, the
index `MEMORY.md`; the notes it links are not in the context (Claude reads them on
demand). So for auto memory the reader checks the listed path (absolute, named
`MEMORY.md`, no hidden character, a regular file and no link: else the group shows
`REASON.badIndex` and lists nothing), lists its folder once with `$.fs.list` (which
reports each entry as it stands, a link as `other` with `isLink`, but follows the folder
path itself when that is a link), drops every entry whose name holds `/` or `\`, and keeps
the plain regular `*.md` entries directly in it, not `MEMORY.md`, not dot-files, sorted,
at most `MAX_NOTES` (200; the rest counted). No path comes from a note's text, from an
index link or from input. Every file goes through `readOne()`: `$.fs.stat(path,
{ resolve: true })` first, a link (`REASON.link`) or anything but a regular file
(`REASON.notFile`) is not read, nor a file whose `realPath` is not its folder's real path
(`realFolder()`, asked once per folder per reading) plus its own name
(`REASON.elsewhere`; a Windows path compared in any case); then at most `READ_CAP`
(256 KB, `isCut`) with `{ offset: 0, length }`, within `TOTAL_CAP` (4 MB) per reading
(`REASON.budget`); then a second stat, and the text is dropped (`REASON.changed`) when
the size, the modified time or the real path moved or the file became a link; a failure
is `REASON.unreadable`. Listed files are capped at `MAX_LISTED` (200). `tests/smoke.sh`
checks that `$.fs.read`, `$.fs.stat` and `$.fs.list` appear only in `hooks/reader.ts`, no
other `$.fs` call anywhere but the source check's one `$.fs.exists`, none of a list of
acting calls, that `$` is never aliased or destructured, and - with `claude` on PATH, as
in CI's manifests job - that every call `claude plugin validate` lists is on the
script's `ALLOWED` list, one line of reason each.

**Paths shown or not.** The breakdown's `isPersistedOffBox` says whether what is drawn is
stored off this machine (Remote Control); the types say a command printing memory paths
leaves them out unless it is `false`. So `showsPaths` is `isPersistedOffBox === false`:
otherwise every title and stamp shows the base name only, and the requests carry the
file's base name in place of the path. A request asks again at the press
(`pressedNow()`, `summary`, no request sent; a failure counts as hidden) and is built
from that answer, a confirmed Replace too (a twin it makes ambiguous fills nothing and
toasts `NO_REQUEST.twin`); when the reading showed paths and the answer
now hides them, `pane.loads` is bumped so the pane reads again and hides them as well.

**What the pane draws.** `memoOf()` in `hooks/memo.ts` turns the reading into groups in
`GROUP_ORDER` (Project, Local, User, Managed, AutoMem, then any other label), files in
the engine's order, notes by file name. A row: ▸/▾, the title (a note's front-matter
`name`, else its file name; any other file its path shortened below the project root or
`~`, `shortPath()`), then dim the type word (`metadata.type`, or a top-level `type`), the
`description`, the size (`sizeLabel()`: the engine's tokens for a loaded file,
`~`bytes/4 and "on demand" for a note), "not read" or "cut". The header counts the loaded
files and their tokens and the notes on demand. `frontMatter()` reads three keys by hand,
no YAML library: the first 200 lines and 32 KB at most, each line's first 1000
characters, quoted values and their escapes, a folded block; anything else is skipped, a
front matter that never closes is none. Every string drawn passes `cleaned()` /
`bodyLine()` (escape sequences out; control and format characters but the zero-width
joiner as spaces) or `shownPath()` (each hidden character as `<U+XXXX>`), and note text
is drawn as plain `Text` lines (`wrap`), never Markdown.

**Reading a note.** A row is a `plain` Button (`vero-memo-row-<id>`); a press sets
`pane.expanded` to its path (again: closes it), so one note is open at a time. It shows
`FIRST_LINES` (40) of the body without its front matter and a **show more** button
(`pane.isFull`, then `MAX_LINES`, 400, the rest counted), each line cut at 400
characters, then a dim line with the file and its modified date (UTC), then the buttons.

**The two requests.** `offerOf()`: an `AutoMem` note gets **ask Claude to update** and
**ask Claude to remove**, a Project, Local or User file update only, Managed or any other
label nothing. What a request names is `targetOf()`, worked out when the files are read:
the front-matter name (a note's only) when, trimmed, it is ordinary (`isOrdinaryName()`),
else the file's base name; the base name, which must be ordinary or the row offers no
button and draws `NO_REQUEST.badName` in their place; and the path when
`isOrdinaryPath()` holds. Ordinary text is 1..80 characters (a path part 1..255, a path
1024) of letters and digits of any script, a combining mark (at most two in a row) right
after a letter, a single-code-point emoji (`\p{Extended_Pictographic}` that is `\p{So}`),
single ASCII spaces with none at either end, and `- _ . , : ; ' & + # ! ? %` (no `@`: Claude
Code reads `@name` after a space as a file to attach); never a
modifier letter (U+02B0-U+02FF), a Hangul filler, Khmer's silent vowels, a variation
selector, the combining grapheme joiner or an emoji sequence. A path is split on its own
separator (`/` alone unless it starts with a drive), its first part may be empty (the
root), `~` or a drive, and no part is `.` or `..`. A file whose base name is `MEMORY.md` in any case offers nothing
(`NO_REQUEST.index`). `markTwins()` in `memo.ts` marks a target `isTwin` when `hasTwin()`
finds another file of its group whose base name has the same `twinKey()`
(`normalize('NFKC')`, then lower, upper and lower case, NFKC again, and `i` with a
combining dot as `i`: composed and decomposed accents, ligatures, full-width letters, any
case in full - final and other sigma, `ß` and `ss`, Turkish dotted and dotless i), counted over every file the engine listed for the group
(`Reading.listed`, past `MAX_LISTED` too) or every entry of the notes' folder
(`AutoMemory.paths`: links, folders, dot-files and notes past `MAX_NOTES` too); a twin
whose request would carry no path (`isAmbiguous()`: paths hidden, or the path not
ordinary) offers no button and draws `NO_REQUEST.twin`. Look-alike letters of different
scripts (Latin `a`, Cyrillic `а`) are not twins: no normalisation joins them. The sentences are constants (`updateFill()`, `removeFill()`): the
name in double quotes, then ` (<path>)` where paths may show and the path is ordinary,
else ` (project)`, ` (local)` or ` (user)` for a file of those groups (`FILL_GROUPS`, looked up with `Object.hasOwn`, as `GROUP_TITLES` is; the sentence then says "memory file"), else
` (file <base name>)`, left out when the name is the base name. `ask()` decides at the
press, from `pressedNow()` in `reader.ts`: the breakdown again (`summary`) for whether
paths may show and the group's files now, and for a note its folder listed again; the
twin check runs on that fresh list (a folder that cannot be listed, an answer without the
list, or a failed answer, counts as a twin), so a file of the same name loaded or written after the drawing is
caught. `pane.confirming` keeps the row's file and group for it. It then reads the box: a draft becomes `pane.confirming` (what is asked and the target, not the sentence)
and `REPLACE_QUESTION` with Replace / Cancel (`vero-memo-replace`, `vero-memo-cancel`); a
refused fill toasts `fillRefusedToast()` and the pane stays; a filled box closes the pane
(`$.ui.close`), so the prompt has the keys at once.

**The two audits.** Under **↻ reload**, one per line: **ask Claude to audit instructions**
(`vero-memo-audit-instructions`) and, when the auto-memory group has a note (the filter
aside), **ask Claude to audit memory notes** (`vero-memo-audit-notes`). `askAudit()` puts
the fixed text of `AUDIT_FILL` (`notes.ts`; no name or path in it) into the box:
`/claude-api prompt-audit`, a skill that ships with Claude Code and audits the working
directory only unless the request names more, or a plain request to review the notes. A
draft is asked about in the buttons' place (`pane.confirmingAudit`,
`vero-memo-audit-replace`, `vero-memo-audit-cancel`); one question shows at a time.

**The index check.** `indexLinks()` takes from MEMORY.md every `](name.md)` naming a plain
file in its own folder (no separator, no `..`, no scheme, no dot-file); the names are only
compared, never opened. `indexIssues()`: a linked name not in the folder listing is a dim
`! <name>: MEMORY.md links to it, but there is no such file` row; a listed note with no
link gets `! no line for it in MEMORY.md` under its row.

**When it reads.** The `Pane` render reads only when `pane.loads` changed (`memoFor()`, a
module cache of the reading's promise); a filter keystroke, a row opened or a redraw only
draws. `loads` is bumped by the command, **↻ reload** (`vero-memo-reload`), a main
`turn.complete` while the pane is open (`$.ui.panes()`), and `session.end`. The render
writes no state; a reading that fails is dropped from the cache, so the next drawing reads
again, and the render's `.catch` draws one dim line (`TOAST.unreadable`) and **↻ reload**
under it.

**State.** `view` is the source check's; `pane` holds `filter`, `expanded`, `isFull`,
`confirming`, `confirmingAudit` and `loads` (types/index.d.ts). `session.end` (a `/clear`) resets the pane
to `EMPTY_PANE` with `loads` bumped and drops the module cache, so an open pane shows the
new conversation's memory files. `session.start`, `turn.start` and `session.end` fail
quiet, each step on its own; `turn.start` writes `view` only when it changed. A stopped copy's hooks pass
through: its command opens nothing, its pane render (one left open) draws one dim line,
and it reads and keeps nothing.

**Source check.** VeroMemo works only when installed from VeroPlugins or loaded as a
development copy. `refreshSource()` runs first in `session.start` and again on
`turn.start` - every turn while stopped, at most every 10 s (`RECHECK_MS`,
`$.clock.now()`) while working: `sourceOf($.plugin.root)` reads the marketplace off the
root (`<config dir>/plugins/cache/<marketplace>/<plugin>/<version>`; no such segment means
`dev`), and a `home` copy then reads `$.settings.read({ source })` for `user`, `project`
and `local` and asks `legacyCopies()` whether an older copy of `vero-memo` is still enabled
under another marketplace; such a copy counts only when its install folder exists
(`$.fs.exists(cacheDirOf())`, a failed check counting as absent), so a settings line alone
never stops the plugin. `foreign`, or a legacy copy, means **stopped** (`view.source`,
`view.legacy`): every hook's first line is the engine's own behaviour; `session.start`
registers the command and shows one toast; `/vero-memo` answers `stoppedMarkdown()` /
`legacyMarkdown()`; and the `AbovePrompt` hook, otherwise `next(e)`, draws the stopped
row - `stoppedBand()` with a `MOVE_LABELS` button per `moveSteps()` command
(`vero-memo-move:1..4`), or `legacyBand()` with a `REMOVE_LABELS` button per
`removeSteps()` command (`vero-memo-move:remove-1..2`), then `RESTART_NOTE`, then what
`next(e)` drew beneath - with no ×. The old marketplace's removal is offered only for
one named `vero…` (`isVeroMarketplace()`): any other may hold plugins the person uses.
A button puts its command
(`moveSteps()` / `removeSteps()`) into the prompt box with `$.prompt.fill({ mode: 'replace' })` for the
person to press Enter on. A draft in the box (`$.prompt.read()`) is asked about first
(`view.confirmingFill`, `REPLACE_QUESTION`, `vero-memo-move:replace` / `vero-memo-move:cancel`);
a refused fill toasts `fillRefusedToast()`. All texts, keys and rules come from
`hooks/source-check.ts`, the byte-identical copy of VeroPlugins' canonical file; its table
is `tests/source-check.test.ts`. The test seam: a `dev` copy reads
`$.env.get('VERO_TEST_ROOT')` and, when set, takes its source from that path; only a dev
copy consults it, so no installed copy can opt out.

## Gotchas discovered the hard way

- **Never declare `hooks` in `plugin.json`.** `hooks/hooks.json` is auto-discovered;
  naming it in the manifest loads it twice and the plugin fails to load.
- **`hooks.json` names the module and nothing else.** `tests/smoke.sh` asserts the content.
- **Never add a top-level `bin/`.** claude.ai organization distribution rejects it.
- **`version` in `plugin.json` pins the plugin.** The catalog is VeroPlugins; never put
  `version` in its entry.
- **`name` is the user-visible key** in `enabledPlugins`. Renaming needs `renames` in
  VeroPlugins' catalog.
- **`$.plugin` has `name` and `root` only, no provenance.** `<name>@<marketplace>` exists
  on the `plugin.register` event, which a plugin cannot hook for itself; the path is the
  source check.
- **`$.settings.read({ source: 'user' | 'project' | 'local' })`** returns that one file's
  object, `enabledPlugins` included, with no permission prompt; a scope with no file is
  `{}`. In a test it is an op answered with `{ value }`.
- **`$.env.get` takes a string literal**; `claude plugin validate` lists the names read.
  `mock.env` answers it in a test from a fixed set; a test that changes the environment
  between turns answers `env.get` itself.
- **The command name must be a literal** in both `$.command.register` and the
  `command.run` matcher. Through a `const`, `claude plugin validate` lists the hook as a
  gate without `.catch` instead of "answers its own command".
- **Every hook but `session.start`, `turn.start` and `session.end` ends with a `.catch`.**
  A hook that throws is skipped; `claude plugin validate` flags `ui.close`, `tool.call`
  and a render that replaces the engine's drawing without one. The handler is `next(e)`
  on the engine's own events (there it answers what the hook's own `next` settled to and
  runs nothing twice), `{ text: TOAST.error }` for `/vero-memo`, one dim line and
  **↻ reload** for the plugin's own pane (its press also asks
  `$.ui.invalidate('ui.render')`: a drawing that failed may have read no state to be drawn
  again on). A promise nobody awaits ends in a `.catch` too: a press goes through
  `pressed()`, and a toast built from a read that may have fallen back is never empty.
- **`/clear` fires `session.end` (`reason: 'clear'`) and no `session.start`.** The
  conversation goes on under a new session id with the same process, state and panes.
  `session.end` resets only what belongs to the conversation; what a later hook needs
  from `session.start` is kept there or worked out again when first needed; a pane left
  open keeps its content. Anything that must outlast the session goes in `$.store`.
- **A test answers every event the plugin's hooks call `next` on** - `ui.render`,
  `turn.start`, `session.end` - or the kit fails with "no implementation".
- **`$.fs` has no delete.** Anything written to disk stays.
- **The `AutoMem` memory file is the index alone.** The engine loads `MEMORY.md` into the
  context and none of the notes it links; the notes come from the index's folder listing.
- **`$.fs.list` reports a symbolic link as `other` with `isLink`**, and `$.fs.stat`
  describes what a link points at, with `isLink` true: both are checked.
- **The engine has no read that refuses a link.** A file can still be swapped for a link
  between the stat and the read; the second stat drops the text when the swap is still in
  place or the file's size, time or real path moved, but a swap undone before that second
  stat is not seen. A hard link has the real path of its own name, so `x.md` hard-linked to
  a file elsewhere is read. A folder on the way that is a link is followed, by design: the
  check is the folder's real path plus the name. On a case-insensitive Mac volume a
  listed path in another case than the file's may be refused as `REASON.elsewhere`.
- **A Text holding a C0 or C1 control character makes the engine refuse the whole tree**,
  which would blank the pane: everything drawn is cleaned first.
- **`$.session.usage()` gives the breakdown only with `breakdown` passed**, and only with
  a session bound; `full` sends token-count requests, `summary` none.
- **The mod API is early access.** Re-run `claude plugin validate` and `claude plugin test`
  against each new Claude Code release before cutting one of ours.

## Testing

```bash
tests/smoke.sh                                   # repo invariants
claude plugin test ./plugins/vero-memo              # stopped mode, the source check's table, your tests

claude plugin validate ./plugins/vero-memo          # manifest, hooks module, state contract
claude plugin validate ./plugins/vero-memo --strict # for CI
```

Loading the plugin once with `--plugin-dir` makes the engine write its declarations into
`plugins/vero-memo/.claude-plugin/types/` (self-ignored) and a `tsconfig.json` beside
`plugin.json` (in `.gitignore`); after that, `npx -p typescript tsc -p plugins/vero-memo`
type-checks the module and the tests.

Live, in a scratch repository:

```bash
claude --plugin-dir /path/to/VeroMemo/plugins/vero-memo
```

Type `/vero-memo`: the pane lists the project's CLAUDE.md, your own, and the auto-memory
notes with "on demand" sizes; the header's tokens match `/context`'s memory files. Press a
note: its text, without its front matter; press another: the first closes. Filter by a
word from a note's text. Press **ask Claude to update**: the pane closes and the box holds
`Update the memory note "<name>" (<path>): `; finish it and send; after Claude's answer,
reopen and see the change. With a draft in the box, a button asks "Replace your draft?".
Ask Claude to add a note without touching MEMORY.md: after the turn the open pane marks
it `!`. `/clear` with the pane open: it reads again.

Add a case to the tests for anything you fix in the module, and to `smoke.sh` for
anything in the scripts.

## Cutting a release

**Trigger.** The owner says "update version", "bump the version", "prepare a release" or
anything equivalent. Run the whole procedure; do not start it unprompted, and do not skip
steps because the change looks small.

### 1. Collect every change since the last release

```bash
# tags are plain `v<version>`, e.g. v1.0.0. A pattern that matches nothing fails silently
# and rebuilds a changelog for work already shipped, so keep these two in step.
LAST="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null)"
[ -n "$LAST" ] || LAST="$(git log -1 --format=%H \
    -S'"version"' -- plugins/vero-memo/.claude-plugin/plugin.json)"

git log --no-merges --format='%h %s' "$LAST..HEAD"
git diff --stat "$LAST..HEAD"
git diff "$LAST..HEAD" -- plugins/vero-memo
```

Read the diff, not only the subjects. Keep CI, tests and internal refactors out of the
user-facing notes.

### 2. Propose a number

| What changed | Bump |
| :-- | :-- |
| a command, option or key removed or renamed | major - `2.0.0` |
| a new option, button or capability | minor - `1.1.0` |
| fixes, wording, docs, CI, tests only | patch - `1.0.1` |

### 3. Ask before editing anything

Put it to the owner with `AskUserQuestion`: the computed number first, the neighbouring
ones as alternatives, each labelled with why it fits. Their answer wins. Never bump
without a reply.

### 4. Make the edits

- **`plugins/vero-memo/.claude-plugin/plugin.json`** - `version`. The only place a
  version has any effect. Never also in the marketplace entry.
- **`plugins/vero-memo/CHANGELOG.md`** - a new `## <version> - <YYYY-MM-DD>` at the top,
  user-facing, grouped, never raw commit subjects.
- Anything the release makes untrue in `README.md`, `plugins/vero-memo/README.md` (keep
  them byte-identical) or this file.
- Run `tests/smoke.sh`, `claude plugin test ./plugins/vero-memo` and both
  `claude plugin validate` commands, and report the result.

### 5. Hand back - never execute

No commit, no push, no tag. Leave the edits unstaged and hand the owner:

1. The one-line commit message.
2. **Release notes** for the GitHub Release body: the changelog entry as a standalone
   note, opening with one sentence on why anyone should care.
3. The commands:

```bash
git add -A && git commit -m "VeroMemo <version>" && git push
git tag v<version> && git push origin v<version>
gh release create v<version> --title "VeroMemo <version>" --notes-file notes.md
```

### What a release actually is

Users' marketplace is VeroPlugins, whose `vero-memo` entry follows this repository's
**`main`** (a `git-subdir` source, no ref), so pushing a bumped `version` to `main` **is**
the release; the tag and the GitHub Release announce it. The `v<version>` tag also runs
`.github/workflows/release.yml`, which sends `plugin-released` to VeroPlugins (secret
`VEROPLUGINS_DISPATCH_TOKEN`), whose CI then re-checks the entry against this repository.
A fix pushed without a version bump reaches nobody (the cache is keyed by version, at
`~/.claude/plugins/cache/vero-plugins/vero-memo/<version>/`), and unfinished work on
`main` ships the moment the version changes - keep it on a branch. Users update with
`/plugin marketplace update vero-plugins`, then `/plugin update vero-memo@vero-plugins`,
and a restart.

## Open ideas, not implemented

None yet.
