#!/bin/zsh
# Double-click to open dotline. Close this window to stop it.
cd "$(dirname "$0")"
( sleep 1.5 && open "http://127.0.0.1:8983" ) &
node --env-file-if-exists=.env server/latest.ts
