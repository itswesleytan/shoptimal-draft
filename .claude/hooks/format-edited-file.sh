#!/usr/bin/env bash
# PostToolUse hook: run Prettier on the file Claude just wrote or edited.
# Best effort only — never blocks or fails the edit.
file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null)
[[ -z "$file" || ! -f "$file" ]] && exit 0
case "$file" in
  *.ts|*.tsx|*.js|*.json|*.md|*.yml|*.yaml) ;;
  *) exit 0 ;;
esac
if ! command -v node >/dev/null 2>&1 && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi
root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
[[ -x "$root/node_modules/.bin/prettier" ]] || exit 0
"$root/node_modules/.bin/prettier" --write --log-level=silent "$file" >/dev/null 2>&1
exit 0
