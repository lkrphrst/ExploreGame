#!/bin/bash
cd "$(dirname "$0")"

PORT=8000
URL_ADMIN="http://127.0.0.1:${PORT}/admin"
URL_DEMO="http://127.0.0.1:${PORT}/?demo=1"
URL_EMBED="http://127.0.0.1:${PORT}/"

clear
echo "=========================================="
echo "   GPS Explore Game - Local Launcher"
echo "=========================================="
echo ""

# If an older server is already running on this port, restart it so code updates take effect
EXISTING_PIDS=$(lsof -ti tcp:${PORT} 2>/dev/null)
if [ -n "${EXISTING_PIDS}" ]; then
  echo "Restarting existing server on port ${PORT}..."
  kill ${EXISTING_PIDS} 2>/dev/null || true
  sleep 0.6
fi

echo "Starting local server..."
echo ""
echo "  1) Admin Panel:      ${URL_ADMIN}"
echo "     Password:         admin123"
echo ""
echo "  2) Test Player:      ${URL_DEMO}"
echo "     (Click anywhere on the map to simulate walking!)"
echo ""
echo "  3) Clean User View:  ${URL_EMBED}"
echo ""
echo "------------------------------------------"
echo "Keep this window open while testing."
echo "Close this window (or press Ctrl+C) to stop."
echo "=========================================="
echo ""

# Wait until the server is accepting connections, then open the browser tabs
(
  for _ in $(seq 1 30); do
    if python3 -c "import socket, sys; s = socket.socket(); s.settimeout(0.3); res = s.connect_ex(('127.0.0.1', ${PORT})); s.close(); sys.exit(0 if res == 0 else 1)"; then
      open "${URL_ADMIN}"
      sleep 0.4
      open "${URL_DEMO}"
      break
    fi
    sleep 0.2
  done
) &

# Keep server in foreground so closing this window stops it cleanly
exec python3 server.py
