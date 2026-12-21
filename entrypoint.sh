#!/usr/bin/env bash
set -e

if [[ -n "$PUID" && ! "$PUID" =~ ^[0-9]+$ ]] || [[ -n "$PGID" && ! "$PGID" =~ ^[0-9]+$ ]] || [[ -z "$PUID" && -n "$PGID" ]]; then 
  echo "[entrypoint] ERROR: PUID and PGID must be numeric integers or unset." >&2
  exit 1
fi

# If PUID is not set or is 0, run as root (backwards-compatible default)
if [ -z "$PUID" ] || [ "$PUID" -eq 0 ]; then
  if [ -n "$UMASK" ]; then
    umask "$UMASK"
  fi
  if [ $# -eq 0 ]; then
    set -- /app/convertx
  fi
  exec "$@"
fi

PGID=${PGID:-$PUID}
UMASK=${UMASK:-002}

umask "$UMASK"

if [ "$PGID" -ne "$(id -g convertx)" ]; then
  groupmod -o -g "$PGID" convertx
fi

if [ "$PUID" -ne "$(id -u convertx)" ]; then
  usermod -o -u "$PUID" convertx
fi

# Ensure home directory exists and is owned by convertx
mkdir -p /home/convertx
if [ "$(stat -c '%u:%g' /home/convertx)" != "$PUID:$PGID" ]; then
  chown -R convertx:convertx /home/convertx
fi

# yt-dlp updates itself in place (UI "Update" button), so the app user must own it
if [ -d /opt/yt-dlp ] && [ "$(stat -c '%u:%g' /opt/yt-dlp/yt-dlp)" != "$PUID:$PGID" ]; then
  chown -R "$PUID:$PGID" /opt/yt-dlp
fi

# Fonts mounted from Windows (compose.yaml) are indexed in the background, so LibreOffice finds
# them (pdfslides embeds them into presentations) without delaying the start. Runs as root: the
# system font cache in /var/cache/fontconfig is then shared by every user.
if [ -d /usr/share/fonts/windows ] || [ -d /usr/share/fonts/windows-user ]; then
  (fc-cache >/dev/null 2>&1 &)
fi

# The output folders are mounted from the host and are never chowned: they hold the user's own
# files (e.g. the Windows Downloads folder).

export HOME=/home/convertx

if [ $# -eq 0 ]; then
  set -- /app/convertx
fi

exec gosu convertx "$@"

