#!/bin/zsh
# Double-click to play
cd "$(dirname "$0")" && exec node serve.mjs --open
