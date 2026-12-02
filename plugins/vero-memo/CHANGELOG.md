# Changelog

## 1.0.0 - 2026-12-02

### New

- `/vero-memo`, typed by you, opens a pane that lists every memory file of the conversation - the
  project's, your own and your organization's CLAUDE.md files, rule files, and the
  auto-memory index - grouped by where it comes from, with its size in tokens and the
  total.
- The auto-memory notes are listed too, from the index's folder, with their name, type
  and one-line description, and their size as an estimate: Claude reads them only when it
  needs one.
- Press a row to read the note in place, one at a time; a long note shows its first 40
  lines and **show more**. Type to filter by name, description or text.
- **ask Claude to update** and **ask Claude to remove** write a request into the prompt
  box for you to finish or send; nothing changes until you do and approve what Claude
  does. Remove is offered for auto-memory notes only; a managed file offers neither.
- A note missing from MEMORY.md, and an index line whose file is gone, are marked with `!`.
- The pane reads the files again on **↻ reload**, after each answer while it is open, and
  after `/clear`.
- VeroMemo only reads: it changes no file, keeps no data, does not read a file that is a
  link or is reached through one (a linked folder on the way aside), and reads at most
  256 KB of a file.
- A request carries only ordinary text and always names the note's file - by its path, or
  by its file name while Claude Code keeps paths hidden (Remote Control), which is checked
  again at the press. A file whose name cannot go into a request offers no button, nor does
  one that shares its name with another file of its group while its path cannot be shown.
- Installs from [VeroPlugins](https://github.com/GomelHawk/VeroPlugins), the one
  marketplace for every Vero plugin. A copy installed from anywhere else pauses and shows,
  above the prompt, the buttons that move it there.
