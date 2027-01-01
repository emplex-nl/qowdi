#!/bin/sh
# Installs Qowdi: one program, in ~/.local/bin. Starting it asks whether to install the server here or to sign in to one you have.
main() {
  set -eu
  from="https://qowdi.emplex.nl/releases"
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) echo "Qowdi runs on a Mac and on Linux."; exit 1 ;;
  esac
  case "$(uname -m)" in
    arm64|aarch64) arch=arm64 ;;
    x86_64|amd64) arch=amd64 ;;
    *) echo "There is no Qowdi for this kind of computer."; exit 1 ;;
  esac
  file="qowdi-$os-$arch"; to="$HOME/.local/bin"; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  echo "Downloading Qowdi"
  curl -fsSL --proto '=https' -o "$tmp/checksums.txt" "$from/checksums.txt" || { echo "Qowdi cannot be downloaded right now. Try again in a few minutes."; exit 1; }
  curl -fL --proto '=https' --progress-bar -o "$tmp/$file" "$from/$file"
  want="$(awk -v f="$file" '$2 == f { print $1 }' "$tmp/checksums.txt")"
  if command -v sha256sum >/dev/null 2>&1; then have="$(sha256sum "$tmp/$file")"; else have="$(shasum -a 256 "$tmp/$file")"; fi
  if [ -z "$want" ] || [ "${have%% *}" != "$want" ]; then echo "The download is not the expected file, so nothing was installed."; exit 1; fi
  mkdir -p "$to"; chmod 755 "$tmp/$file"; mv "$tmp/$file" "$to/.qowdi-new"; mv "$to/.qowdi-new" "$to/qowdi"
  start="Start it with: qowdi"
  case ":$PATH:" in *":$to:"*) ;; *)
    case "${SHELL:-}" in */zsh) rc="$HOME/.zshrc" ;; */bash) rc="$HOME/.bashrc" ;; *) rc="$HOME/.profile" ;; esac
    grep -qs '.local/bin' "$rc" || printf '\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$rc"
    start="Open a new terminal window and start it with: qowdi" ;;
  esac
  echo "Qowdi is installed."
  # The first start goes on right here, when somebody is there to answer.
  if [ "${QOWDI_NO_START:-}" = "" ] && [ -r /dev/tty ] && [ -w /dev/tty ] && ( : < /dev/tty ) 2>/dev/null; then "$to/qowdi" < /dev/tty || true; fi
  echo "$start"
}
main
