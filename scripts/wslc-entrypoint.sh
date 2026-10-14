#!/bin/sh
chown -R node:node /home/node/.copilot 2>/dev/null
while true; do
  su -s /bin/sh node -c "exec node backend/dist/server.js"
  rc=$?
  if [ "$rc" -ne 42 ]; then
    exit $rc
  fi
  echo "[AIRA] Restarting... (exit code 42)"
  sleep 1
done
