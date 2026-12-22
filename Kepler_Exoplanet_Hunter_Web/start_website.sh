#!/bin/sh
cd "$(dirname "$0")"
echo "Open http://localhost:8000 in your browser. Press Ctrl+C to stop."
python3 -m http.server 8000 --bind 127.0.0.1
