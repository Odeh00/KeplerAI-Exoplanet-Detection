@echo off
cd /d "%~dp0"
echo Starting the Kepler website at http://localhost:8000
echo Keep this window open. Close it to stop the website.
start "" http://localhost:8000
python -m http.server 8000 --bind 127.0.0.1 || py -m http.server 8000 --bind 127.0.0.1
pause
