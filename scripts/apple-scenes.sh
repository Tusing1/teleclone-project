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
  # Xcode can finish booting SpringBoard before WebKit is ready on an
  # entirely new CI simulator. Give the first WebView time to warm up.
  for step in {1..205}; do
    if test -s "$data/tmp/ready-$scene"; then
      echo "Verified $scene after $step checks"
      break
    fi
    if [[ "$step" == 120 ]]; then
      echo "Retrying $scene once on the warmed simulator"
      xcrun simctl launch --terminate-running-process "$DEVICE" com.studygram.app -StudyGramScene "$scene"
    fi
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
# Keep this test separate from the ordinary screenshots. Simulator runtimes
# can decline CallKit. Only save the extra frame if CXProvider accepted it.
if [[ "$KIND" == iPhone ]]; then
  xcrun simctl ui "$DEVICE" appearance light
  SIMCTL_CHILD_STUDYGRAM_TEST_INCOMING=1 xcrun simctl launch "$DEVICE" com.studygram.app -StudyGramScene inbox
  for step in {1..115}; do
    if test -s "$data/tmp/local-call-reported" || test -s "$data/tmp/local-call-unavailable"; then break; fi
    sleep 1
  done
  for marker in "$data"/tmp/local-call-*; do
    if test -s "$marker"; then basename "$marker"; fi
  done
  if ! test -s "$data/tmp/local-call-validated"; then
    echo '::error::Simulator invitation never reached native validation'
    exit 1
  fi
  if test -s "$data/tmp/local-call-reported"; then
    echo 'CXProvider accepted a local incoming invitation'
    sleep 3
    xcrun simctl io "$DEVICE" screenshot "$RUNNER_TEMP/previews/iPhone-local-call.png"
    for step in {1..25}; do
      if test -s "$data/tmp/local-call-ended"; then break; fi
      sleep 1
    done
    test -s "$data/tmp/local-call-ended"
    echo 'The remote-end test cleared the local invitation'
  elif test -s "$data/tmp/local-call-timeout" && test -s "$data/tmp/local-call-unavailable"; then
    echo '::notice::Simulator did not answer CXProvider. The watchdog released the pending call.'
  elif test -s "$data/tmp/local-call-unavailable"; then
    echo '::notice::CXProvider declined the local invitation on this Simulator'
  else
    echo '::error::No local CallKit completion received'
    exit 1
  fi
  xcrun simctl terminate "$DEVICE" com.studygram.app
fi
xcrun simctl shutdown "$DEVICE"
