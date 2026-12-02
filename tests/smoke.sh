#!/usr/bin/env bash
# VeroMemo smoke test. No network, no credentials - just bash, grep and python3, so it
# runs identically on a developer's machine and on a CI runner. With `claude` on PATH it
# also holds the module's `$` calls to the allow-list below; without it, that one check
# is skipped.
#
#   tests/smoke.sh
#
# It guards the repository's invariants. The module's own logic is TypeScript and is
# tested by `claude plugin test ./plugins/vero-memo`. Add a case here for anything you fix
# in the scripts.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN="$ROOT/plugins/vero-memo"

pass=0 fail=0
ok()   { pass=$((pass+1)); printf '  \033[32mok\033[0m    %s\n' "$1"; }
no()   { fail=$((fail+1)); printf '  \033[31mFAIL\033[0m  %s\n' "$1"; [ $# -gt 1 ] && printf '        %s\n' "$2"; }

echo "== the module's footprint =="

# VeroMemo only reads. It writes no file, runs nothing, calls no tool, command or model,
# keeps nothing, reaches no network, and never sends a prompt or adds to the
# conversation: its one effect outside its pane is $.prompt.fill, on a button pressed.
for f in "$PLUGIN"/hooks/*.ts "$PLUGIN"/hooks/*.tsx; do
  [ -e "$f" ] || continue
  name="${f#"$ROOT"/}"
  if grep -nE '\$\.fs\.write|\$\.process|\.process\.(run|spawn)|asUser|\$\.tool\.call|\$\.command\.run|\$\.model|\$\.store|\$\.http|\$\.prompt\.submit|\$\.session\.append|\$\[|\$\.fs[^.]|\$\.fs$' "$f"; then
    no "reads only, acts nowhere: $name" "the lines above act outside the plugin's promise"
  else
    ok "reads only, acts nowhere: $name"
  fi
done

# File reads go through hooks/reader.ts alone, which reads only the paths the engine lists
# and the one listing of the auto-memory folder: $.fs.read, $.fs.stat and $.fs.list appear
# nowhere else, no other $.fs call appears at all, and $.fs.exists only once, in the
# source check.
outside="$(grep -nE '\$\.fs\.(read|stat|list)\b' "$PLUGIN"/hooks/*.ts "$PLUGIN"/hooks/*.tsx | grep -v '^[^:]*/hooks/reader\.ts:')"
[ -z "$outside" ] && ok "file reads only in hooks/reader.ts" || no "file reads only in hooks/reader.ts" "$outside"
other="$(grep -noE '\$\.fs\.[A-Za-z]+' "$PLUGIN"/hooks/*.ts "$PLUGIN"/hooks/*.tsx | grep -vE '\$\.fs\.(read|stat|list|exists)$')"
[ -z "$other" ] && ok "no other file system call" || no "no other file system call" "$other"
exists="$(grep -noE '\$\.fs\.exists' "$PLUGIN"/hooks/*.ts "$PLUGIN"/hooks/*.tsx)"
case "$exists" in
  */hooks/register.tsx:*:'$.fs.exists') [ "$(printf '%s\n' "$exists" | wc -l | tr -d ' ')" = 1 ] && ok "\$.fs.exists only in the source check" \
    || no "\$.fs.exists only in the source check" "$exists" ;;
  *) no "\$.fs.exists only in the source check" "$exists" ;;
esac

# `$` is only ever spelt `$.noun.call(...)`: never bound to a name or taken apart, so no
# call can hide behind an alias (`const { fs } = $`, `const s = $.session`).
alias_re='=[[:space:]]*\$(\.[A-Za-z]+)?[[:space:]]*(;|$)'
aliased="$(grep -nE "$alias_re" "$PLUGIN"/hooks/*.ts "$PLUGIN"/hooks/*.tsx)"
[ -z "$aliased" ] && ok "\$ is never aliased or destructured" || no "\$ is never aliased or destructured" "$aliased"

# An allow-list: every $ call `claude plugin validate` finds in the hooks module, imports
# followed, must be one of these, whatever the source spells. One line each: the call and
# why VeroMemo makes it.
ALLOWED='
$.clock.now          the source check re-reads at most every 10 s
$.command.register   registers /vero-memo
$.env.get            HOME and USERPROFILE for short paths; VERO_TEST_ROOT for a dev copy
$.fs.exists          the source check: whether an old copy is installed
$.fs.list            the auto-memory folder, once per reading
$.fs.read            the memory files and notes
$.fs.stat            each file before and after its read, and its folder real path
$.prompt.fill        a request or a move command, on a button the person pressed
$.prompt.read        a draft in the box is asked about first
$.session.root       short paths below the project
$.session.usage      the memory files listed, and whether paths may show
$.settings.read      the source check: whether an old copy is enabled
$.state.get          the view and the pane
$.state.set          the view and the pane
$.ui.close           the pane closes once a request is in the box
$.ui.invalidate      reload under a pane that could not be drawn draws it again
$.ui.open            the command opens the pane
$.ui.panes           a finished turn reads again only while the pane is open
$.ui.resolve         the elements the pane and the band draw with
$.ui.toast           a failure or a refused fill
'
if command -v claude >/dev/null 2>&1; then
  validated="$(claude plugin validate "$PLUGIN" 2>&1)"; rc=$?
  calls="$(printf '%s\n' "$validated" | grep -E ' calls: ' | grep -oE '\$\.[A-Za-z]+(\.[A-Za-z]+)*' | sort -u)"
  allowed="$(printf '%s\n' "$ALLOWED" | awk 'NF { print $1 }' | sort -u)"
  extra="$(comm -23 <(printf '%s\n' "$calls") <(printf '%s\n' "$allowed"))"
  if [ "$rc" -ne 0 ]; then
    no "every \$ call is on the allow-list" "claude plugin validate failed: $(printf '%s\n' "$validated" | grep -E '✘|❯ modules' | head -5)"
  elif [ -z "$calls" ]; then
    no "every \$ call is on the allow-list" "claude plugin validate printed no calls: line"
  elif [ -n "$extra" ]; then
    no "every \$ call is on the allow-list" "not allowed: $(printf '%s ' $extra)"
  else
    ok "every \$ call is on the allow-list"
  fi
else
  printf '  skip  every $ call is on the allow-list (needs claude on PATH; CI runs it)\n'
fi

echo
echo "== repository hygiene =="

for f in install.sh uninstall.sh tests/smoke.sh; do
  [ -x "$ROOT/$f" ] && ok "executable: $f" || no "executable: $f" "not +x - it will not run once cloned"
  if grep -q $'\r$' "$ROOT/$f"; then
    no "LF endings: $f" "CRLF found - dies with: /usr/bin/env: 'bash\\r': No such file or directory"
  else
    ok "LF endings: $f"
  fi
done

for f in plugins/vero-memo/.claude-plugin/plugin.json plugins/vero-memo/hooks/hooks.json; do
  if python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$ROOT/$f" 2>/dev/null; then
    ok "valid JSON: $f"
  else
    no "valid JSON: $f"
  fi
done

# macOS still ships bash 3.2 as /bin/bash. `mapfile`/`readarray` are bash 4+. (This file
# names them in the pattern; CI parses it under bash 3.2 instead.)
for f in install.sh uninstall.sh; do
  if grep -qE '^[^#]*\b(mapfile|readarray)\b' "$ROOT/$f"; then
    no "no bash 4+ syntax: $f" "mapfile/readarray needs bash 4; macOS ships 3.2"
  else
    ok "no bash 4+ syntax: $f"
  fi
done

# hooks.json must not be declared in plugin.json as well, or the plugin loads twice.
# Check the parsed key, not the raw text.
if python3 -c 'import json,sys; sys.exit(1 if "hooks" in json.load(open(sys.argv[1])) else 0)' \
     "$PLUGIN/.claude-plugin/plugin.json"; then
  ok "plugin.json does not declare hooks"
else
  no "plugin.json does not declare hooks" "hooks/hooks.json is auto-discovered; declaring it loads the plugin twice"
fi

# The plugin is a mod: hooks.json names the hooks module and nothing else.
if python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1])) == {"modules": ["./register.tsx"]} else 1)' \
     "$PLUGIN/hooks/hooks.json"; then
  ok "hooks.json names only the hooks module"
else
  no "hooks.json names only the hooks module" "a command hook beside it is never needed here"
fi

# VeroPlugins is the only marketplace: this repository publishes no catalog of its own,
# names no other, and the plugin carries the shared source check that enforces it.
[ ! -e "$ROOT/.claude-plugin/marketplace.json" ] && ok "no marketplace.json of its own" \
  || no "no marketplace.json of its own" "the catalog is VeroPlugins; delete .claude-plugin/marketplace.json"
for f in hooks/source-check.ts tests/source-check.test.ts; do
  [ -f "$PLUGIN/$f" ] && ok "the plugin carries $f" || no "the plugin carries $f" "copy it from VeroPlugins/shared/"
done
if grep -q 'REPO="GomelHawk/VeroPlugins"' "$ROOT/install.sh" && grep -q 'MARKETPLACE="vero-plugins"' "$ROOT/install.sh"; then
  ok "install.sh installs from VeroPlugins"
else
  no "install.sh installs from VeroPlugins" "REPO must be GomelHawk/VeroPlugins and MARKETPLACE vero-plugins"
fi
# (The tests name made-up marketplaces on purpose, so they are left out.)
other="-market""place"   # spelt in two parts, or this file would match itself
if grep -rqE "[a-z0-9]$other" --exclude-dir=.git --exclude-dir=tests "$ROOT"; then
  no "no other marketplace is named anywhere" "$(grep -rlE "[a-z0-9]$other" --exclude-dir=.git --exclude-dir=tests "$ROOT" | tr '\n' ' ')"
else
  ok "no other marketplace is named anywhere"
fi

# The plugin directory carries its own copies of the README and LICENSE: a marketplace
# install sees only that directory. Byte for byte the same as the repository's, or one
# of them has gone stale. Compared without carriage returns: .gitattributes owns endings.
for f in README.md LICENSE; do
  cmp -s <(tr -d '\r' < "$ROOT/$f") <(tr -d '\r' < "$PLUGIN/$f") && ok "$f is the same in the plugin" \
    || no "$f is the same in the plugin" "edit both, or copy one over the other"
done

# claude.ai organization distribution rejects a plugin with a top-level bin/.
[ ! -e "$PLUGIN/bin" ] && ok "no top-level bin/ in the plugin" \
  || no "no top-level bin/ in the plugin" "organization distribution rejects it"

# Every image the README shows ships in the repository.
for img in $(grep -oE 'assets/[A-Za-z0-9_.-]+' "$ROOT/README.md" | sort -u); do
  [ -f "$ROOT/$img" ] && ok "README image exists: $img" || no "README image exists: $img"
done

echo
if [ "$fail" -eq 0 ]; then
  printf '\033[32m%s passed, 0 failed\033[0m\n' "$pass"; exit 0
else
  printf '\033[31m%s passed, %s FAILED\033[0m\n' "$pass" "$fail"; exit 1
fi
