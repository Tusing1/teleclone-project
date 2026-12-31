#!/bin/bash
# The fixture is added only to the unsigned simulator product, never the device build.
set -euo pipefail
mkdir -p "$RUNNER_TEMP/previews"
app="$RUNNER_TEMP/Derived/Build/Products/Debug-iphonesimulator/App.app"
test -d "$app"
cp scripts/apple-preview.js "$app/simulator-fixture.js"
xcrun simctl bootstatus "$DEVICE" -b
xcrun simctl install "$DEVICE" "$app"
data=$(xcrun simctl get_app_container "$DEVICE" com.studygram.app data)
for scene in inbox channel connect settings; do
  xcrun simctl ui "$DEVICE" appearance light
  xcrun simctl launch "$DEVICE" com.studygram.app -StudyGramScene "$scene"
  for step in {1..80}; do
    if test -s "$data/tmp/ready-$scene"; then break; fi
    sleep 1
  done
  if ! test -s "$data/tmp/ready-$scene"; then
    echo "::error::The fictional $scene screen did not report ready"
    xcrun simctl io "$DEVICE" screenshot "$RUNNER_TEMP/previews/$KIND-$scene-diagnostic.png"
    exit 1
  fi
  for theme in light dark; do
    xcrun simctl ui "$DEVICE" appearance "$theme"
    sleep 3
    file="$RUNNER_TEMP/previews/$KIND-$scene-$theme.png"
    xcrun simctl io "$DEVICE" screenshot "$file"
    test -s "$file"
  done
  xcrun simctl terminate "$DEVICE" com.studygram.app
done
xcrun simctl shutdown "$DEVICE"
