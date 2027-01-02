# Starts Claude Code, Codex or OpenCode for Qowdi, with the sign-in that is already on this computer. $1 says which one.
# It talks the Agent Client Protocol over standard input and output. cli/partner.sh is the same file.
case "$1" in
  claude) pkg=claude-agent-acp; ver=0.120.1 ;;
  codex) pkg=codex-acp; ver=2.18.0 ;;
  opencode) ;;
  *) exit 64 ;;
esac
home="${QOWDI_HOME:-$HOME/.qowdi}"
PATH="$HOME/.local/bin:$HOME/.claude/local:$HOME/.opencode/bin:${PATH:-/usr/bin:/bin}:/opt/homebrew/bin:/usr/local/bin"
good() { node -e 'process.exit(parseInt(process.versions.node) < 22 ? 1 : 0)' >/dev/null 2>&1; }
if ! good; then for d in "$home"/tools/node-*/bin "$HOME"/.nvm/versions/node/*/bin; do [ -x "$d/node" ] && PATH="$d:$PATH"; done; fi
export PATH
# OpenCode brings everything itself
[ "$1" = opencode ] || good || exit 67
# A stand-in for the tests. Only someone at this computer can set it.
[ -n "$QOWDI_PARTNER" ] && exec node "$QOWDI_PARTNER" "$1"
bin=$(command -v "$1") || exit 66
if [ "$1" = opencode ]; then
  # Left alone it changes files and runs commands without asking, and a project can tell it to. This makes it ask, whatever the project says.
  major=$("$bin" --version 2>/dev/null </dev/null | sed -n 's/^[^0-9]*\([0-9][0-9]*\)\..*/\1/p' | head -n 1)
  [ "${major:-0}" -ge 2 ] || exit 69
  ask='{"*":"ask","read":{"*":"allow","*.env":"ask","*.env.*":"ask"},"grep":"allow","glob":"allow"}'
  export OPENCODE_CONFIG_CONTENT="{\"default_agent\":\"build\",\"permission\":$ask,\"agent\":{\"build\":{\"permission\":$ask}}}" OPENCODE_DISABLE_PROJECT_CONFIG=1 OPENCODE_DISABLE_AUTOUPDATE=1
  exec "$bin" acp
fi
at="$home/agents/$1-$ver"
if [ ! -f "$at/node_modules/@agentclientprotocol/$pkg/dist/index.js" ]; then
  mkdir -p "$home/agents" && new=$(mktemp -d "$home/agents/new.XXXXXX") || exit 68
  npm install --prefix "$new" --omit=optional --no-audit --no-fund --ignore-scripts --loglevel=error "@agentclientprotocol/$pkg@$ver" </dev/null >/dev/null 2>&1 || { rm -rf "$new"; exit 68; }
  # Two at once: the first one to finish stays
  mv "$new" "$at" 2>/dev/null; rm -rf "$new" "$at"/new.*
fi
export CLAUDE_CODE_EXECUTABLE="$bin" CLAUDE_AGENT_ACP_PROTOCOL=v1 CODEX_PATH="$bin" NO_BROWSER=1
exec node "$at/node_modules/@agentclientprotocol/$pkg/dist/index.js"
