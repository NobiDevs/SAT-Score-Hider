#!/bin/sh
# Copy the extension files into the Safari Xcode project, then build there.
# Run from anywhere: sh safari/sync.sh
set -e
root="$(cd "$(dirname "$0")/.." && pwd)"
dest="$root/safari/SAT Score Hider/SAT Score Hider Extension/Resources"
for item in manifest.json content.js confetti.js styles.css audio icons popup; do
    rm -rf "$dest/$item"
    cp -R "$root/$item" "$dest/$item"
done
echo "Synced extension files into the Safari project."
