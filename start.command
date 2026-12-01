#!/bin/zsh
# Double-click to start the Poetry Organiser, then close this window to stop it.
cd "$(dirname "$0")"
( sleep 1; open -a Firefox "http://localhost:8417" 2>/dev/null || open "http://localhost:8417" ) &
echo "Poetry Organiser is running at http://localhost:8417"
echo "Leave this window open while you use it. Close it to stop."
python3 -m http.server 8417 --bind 127.0.0.1
