#!/usr/bin/env bash
# Run on the user's machine, after installing Ollama from its official site.
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v ollama >/dev/null 2>&1; then
  echo "Install Ollama first: https://ollama.com/download/mac"
  exit 1
fi
export OLLAMA_HOST=127.0.0.1:11434
export OLLAMA_NO_CLOUD=1
export TRACE_LLM_PROVIDER=ollama
export OLLAMA_MODEL="${OLLAMA_MODEL:-qwen3:4b-instruct}"
if ! [[ "$OLLAMA_MODEL" =~ ^[A-Za-z0-9_-]+:[A-Za-z0-9_.-]+$ ]] || printf '%s' "$OLLAMA_MODEL" | grep -qi cloud; then
  echo "Use a local, explicitly tagged model."
  exit 1
fi
# Do not reuse an arbitrary daemon whose cloud settings are unknown.
if ollama list >/dev/null 2>&1; then
  echo "Ollama is already running. Quit the app / stop its server, then retry."
  exit 1
fi
ollama serve &
daemon=$!
cleanup() { kill "$daemon" 2>/dev/null || true; wait "$daemon" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 130' INT TERM
for ((i=0; i<30; i++)); do
  if ! kill -0 "$daemon" 2>/dev/null; then
    echo "Ollama failed to start."
    exit 1
  fi
  if ollama list >/dev/null 2>&1; then break; fi
  sleep 1
done
if ! ollama list >/dev/null 2>&1; then
  echo "Ollama is unavailable."
  exit 1
fi
if ! ollama list | awk 'NR>1 {print $1}' | grep -Fxq "$OLLAMA_MODEL"; then
  echo "Downloading local model $OLLAMA_MODEL (Internet required for this step)."
  ollama pull "$OLLAMA_MODEL"
fi
python3 -B app.py
