<p align="center">
  <img src="https://raw.githubusercontent.com/GomelHawk/VeroMemo/main/assets/horizontal-logo.png"
       alt="VeroMemo - Mind the memory."
       width="600">
</p>

<p align="center">
  <a href="https://github.com/GomelHawk/VeroMemo/actions/workflows/ci.yml"><img src="https://github.com/GomelHawk/VeroMemo/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/GomelHawk/VeroMemo/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/Claude%20Code-plugin-8a63d2.svg" alt="Claude Code plugin">
</p>

See the memory files Claude Code loaded and the notes it reads on demand, and ask Claude to update or remove one.

Claude Code remembers things between conversations: your CLAUDE.md files, rule files, and
the notes Claude writes for itself in its auto memory. They shape every answer, yet they
are scattered over several folders and easy to forget. VeroMemo shows them all in one
list beside the chat, so you can read what Claude remembers and ask it to fix or forget
a note.

<p align="center">
  <img src="https://raw.githubusercontent.com/GomelHawk/VeroMemo/main/assets/promo.png"
       alt="VeroMemo at work in Claude Code"
       width="840">
</p>

## What you get

- **One list.** Every memory file of this conversation, grouped by where it comes from,
  with its size in tokens and the total.
- **Read any note.** Press a row to read it in place; type to filter by name, description
  or text.
- **Ask, don't edit.** Two buttons write a request into your prompt box: *ask Claude to
  update* or *ask Claude to remove*. You finish or send it, and approve what Claude does.
- **Audit it all.** Two more buttons, at the bottom, ask Claude to look for outdated or
  contradictory instructions, or to review the auto-memory notes.
- **Spots a messy index.** A note missing from the auto-memory index, or an index line
  pointing at a file that is gone, is marked with `!`.
- **Changes nothing itself.** VeroMemo only reads. It writes no file and keeps no data.

## Install

Two commands, typed inside Claude Code. Type the first, press Enter and wait for
`✔ Successfully added marketplace: vero-plugins`, then type the second:

```
/plugin marketplace add GomelHawk/VeroPlugins
```

```
/plugin install vero-memo@vero-plugins
```

Then restart Claude Code. If you already added VeroPlugins for another Vero plugin, only
the second command is needed. There is nothing to configure and no API key involved.

> Type each line on its own. If a panel appears asking for a `marketplace source`, it
> wants only `GomelHawk/VeroPlugins` and nothing else on the line.

Prefer a terminal? The same two commands work there, back to back:

```bash
claude plugin marketplace add GomelHawk/VeroPlugins
claude plugin install vero-memo@vero-plugins
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then
**Plugins**, **Add marketplace** with `GomelHawk/VeroPlugins`, then **Add plugin**.

To check it took, type `/vero-memo`: a pane opens with your memory files.

**Only from VeroPlugins.** VeroMemo works only when installed from VeroPlugins. A copy
installed from anywhere else pauses and shows, above the prompt, the buttons that move
it here: press them one after another, pressing Enter after each, then restart Claude
Code. VeroMemo keeps no data of its own, so nothing is lost on the way.

<details>
<summary>Installing from a copy of this repository</summary>

```bash
git clone https://github.com/GomelHawk/VeroMemo
cd VeroMemo
./install.sh                                    # for you, in every project
./install.sh --scope project ~/work/our-app     # for everyone who works in our-app
```

`install.sh` checks the plugin and installs it from VeroPlugins. `--scope project DIR`
writes VeroMemo into `DIR/.claude/settings.json` - VeroPlugins and the plugin, never the
path of your copy - so once that file is committed, everyone who trusts the folder gets
VeroMemo without installing anything themselves. `--scope local DIR` does the same in
`DIR/.claude/settings.local.json`, for you alone. Without a copy of the repository, the
same team install is two commands run inside that project:

```bash
claude plugin marketplace add GomelHawk/VeroPlugins --scope project
claude plugin install vero-memo@vero-plugins --scope project
```
</details>

## Using it

Type `/vero-memo`. A pane opens beside the chat:

```
5 memory files loaded · 2.1k tokens · 9 notes on demand
[ type to filter names, descriptions and text ]

Project
▸ CLAUDE.md  1.2k
▸ .claude/rules/testing.md  0.3k

User (all your projects)
▸ ~/.claude/CLAUDE.md  0.4k

Auto memory
The index MEMORY.md (0.2k) is always loaded; the notes are read when Claude needs them.
▾ Release steps  project · how a release is cut · ~0.3k on demand
    Bump the version, then write the changelog...
    release-steps.md · modified 2026-11-30
    [ ask Claude to update ]  [ ask Claude to remove ]
▸ Old idea  ~0.1k on demand
  ! no line for it in MEMORY.md

[ ↻ reload ]

[ ask Claude to audit instructions ]
[ ask Claude to audit memory notes ]
```

**What is listed.** The memory files this conversation carries, grouped as Claude Code
loads them: *Project* (the project's CLAUDE.md and rule files), *Local* (your own
CLAUDE.local.md, not checked in), *User* (yours, for every project), *Managed* (set by
your organization), and *Auto memory*. Each row shows the file's size in tokens, the part
of Claude's context it takes.

**Auto memory works in two parts.** Its index, MEMORY.md, is always loaded: one line per
note. The notes themselves are read only when Claude needs one, so they take no room until
then. VeroMemo lists them from the index's folder and shows their size as an estimate,
marked `~` and *on demand*. A note's name, type (*user*, *feedback*, *project*,
*reference*) and one-line description come from the top of the note.

**Reading a note.** Press a row, or move to it and press Enter: it opens in place, and the
one open before it closes. A long note shows its first 40 lines and a **show more**
button. Under the text: where the file is - its path, shortened below the project or your
home folder, or its name alone while paths are hidden (see below) - and the day it last
changed.

**The two buttons.** They only write a request into your prompt box, and the pane closes
so you can type at once:

| Button | Puts into the prompt box |
| :-- | :-- |
| **ask Claude to update** | `Update the memory note "<name>" (<path>): ` - finish the sentence with what to change, then send it; a CLAUDE.md or rule file is called a memory file |
| **ask Claude to remove** | `Remove the memory note "<name>" (<path>) and its line in MEMORY.md.` - send it as it is |

Nothing happens until you send the request, and Claude then asks before it changes a
file, as it always does. If the prompt box already holds a draft, VeroMemo asks
**Replace your draft?** first. Remove is offered only for auto-memory notes; a CLAUDE.md
or rule file offers update only, and a file your organization manages offers neither.
While Claude Code says the conversation is stored off this machine (Remote Control), the
pane and the request show file names only, never full paths; this is asked again when you
press a button. The request then names the note's file in place of its path:
`Update the memory note "<name>" (file <file name>): `, or just `"<file name>"` when the
note has no name of its own; a CLAUDE.md or rule file is named with its group:
`Update the memory file "CLAUDE.md" (project): `. A request carries only ordinary text - letters and digits of
any script, single spaces, a few plain punctuation marks (never `@`, which Claude Code reads
as a file to attach), a single emoji: a note whose name
is anything else is named by its file, a path that is anything else is left out, and a
file whose own name is anything else offers no button and says why; a path with a `.` or
`..` part is left out too. So does a file whose request would carry no path while another
file of its group has a name that reads the same - in any case, with accents composed or
not, as a ligature or in full-width letters (two CLAUDE.md files of the project with paths
hidden, or a link named like a note in its folder): the request could not tell them apart.
This is checked again when you press the button, against the files as they are then. The
index MEMORY.md itself never offers one.

**The audit buttons.** At the bottom of the pane, under **↻ reload**. They work the same
way: the text goes into your prompt box, and nothing happens until you send it.

| Button | Puts into the prompt box |
| :-- | :-- |
| **ask Claude to audit instructions** | `/claude-api prompt-audit` - Claude Code's own check of the project's CLAUDE.md files, rules, skills and prompts for outdated or contradictory text; it reports and proposes changes. It covers the project folder only, unless you add another file, such as `~/.claude/CLAUDE.md`, before you send it |
| **ask Claude to audit memory notes** | `Review the auto-memory notes for this project: find outdated, duplicate or contradictory ones, and notes missing from MEMORY.md. Show me the list and change nothing until I approve.` - shown only when there are notes |

**The `!` marks.** Under a note that has no line in MEMORY.md, and under an index line
whose file does not exist. Ask Claude to tidy the index, or leave it.

**Staying current.** The pane reads the files when it opens, when you press **↻ reload**,
and after each answer of Claude's while it is open, since Claude may have just changed a
note. After `/clear` it shows the new conversation's files. Esc closes the pane.

**What VeroMemo never does.** It never changes, moves or deletes a file, never runs
anything and never sends a prompt. It reads only the files Claude Code lists for the
conversation and the notes in the auto-memory folder. It does not read a file that is a
symbolic link or whose real path is not its folder's plus its own name, and drops what it
read when the file changed meanwhile; a folder on the way that is itself a link is
followed, and a hard link cannot be told apart from the file it shares. It reads at most
256 KB of one file, and shows a short reason instead of a file it will not read.

## Updating

Nothing updates by itself, and Claude Code will not tell you a new version exists. New
versions are announced at
[github.com/GomelHawk/VeroMemo/releases](https://github.com/GomelHawk/VeroMemo/releases);
watch the repository if you want an email.

Inside Claude Code, one command at a time, same as installing:

```
/plugin marketplace update vero-plugins
```

```
/plugin update vero-memo@vero-plugins
```

Then restart Claude Code. From a terminal, where you can run them back to back:

```bash
claude plugin marketplace update vero-plugins
claude plugin update vero-memo@vero-plugins
```

`claude plugin list` shows which version you have.

## Uninstalling

Inside Claude Code:

```
/plugin uninstall vero-memo@vero-plugins
```

or, from a clone, `./uninstall.sh` (`./uninstall.sh --scope project ~/work/our-app` for a
project install). The VeroPlugins marketplace stays registered for your other Vero
plugins.

VeroMemo keeps no data of its own, so nothing is left behind. Your memory files are
Claude Code's and stay where they are.

## Requirements

Claude Code with plugin support, in the terminal or the desktop app. Nothing else to install.

## Contributing

How to test changes, what CI checks and how releases reach users are in
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
