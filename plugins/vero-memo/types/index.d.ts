// What the plugin draws from, for this session only. Add your own fields below the
// three the source check needs; the engine checks every `$.state` write against this.
export type View = {
  // where this copy was installed from: `home` is VeroPlugins, `dev` a --plugin-dir or
  // test copy, `foreign` any other marketplace - that copy is stopped
  source: { kind: 'home' } | { kind: 'dev' } | { kind: 'foreign'; marketplace: string }
  // an older copy of this plugin still enabled under another marketplace; a home copy
  // beside one is stopped until it is removed
  legacy?: { marketplace: string; scope: 'user' | 'project' | 'local' }
  // the move command waiting for "Replace your draft?" to be answered
  confirmingFill?: string
}

// The pane, for this conversation only: what the filter holds, which note is open (by
// its path; one at a time) and whether its whole text shows, the request waiting for
// "Replace your draft?" (which one, what it names, and the file and group it was drawn
// for; its sentence is made when it is filled), the audit waiting for the same question,
// and a counter that a reading bumps so the files are read again
// (on open, on reload, after a finished turn while the pane is open, after a /clear).
export type Pane = {
  filter: string
  expanded?: string
  isFull?: boolean
  confirming?: { what: 'update' | 'remove'; name: string; base: string; path?: string; group?: string; isTwin?: boolean; file: string; label: string }
  confirmingAudit?: 'instructions' | 'notes'
  loads: number
}

declare module 'claude-code' {
  interface PluginState {
    'vero-memo': { view: View; pane: Pane }
  }
}
