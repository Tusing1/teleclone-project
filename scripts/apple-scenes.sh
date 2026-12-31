#!/bin/bash
# The fixture is added only to the unsigned simulator product, never the device build.
set -euo pipefail
mkdir -p "$RUNNER_TEMP/previews"
app="$RUNNER_TEMP/Derived/Build/Products/Debug-iphonesimulator/App.app"
test -d "$app"
cp scripts/apple-preview.js "$app/simulator-fixture.js"
# Build before booting on the small Intel Macs. Competing with Xcode during
# first boot can leave SpringBoard unresponsive even after bootstatus succeeds.
xcrun simctl bootstatus "$DEVICE" -b
launch_scene() {
  local log="$RUNNER_TEMP/launch.log"
  if xcrun simctl launch "$DEVICE" com.studygram.app -StudyGramScene "$1" >"$log" 2>&1; then
    cat "$log"
    return 0
  fi
  cat "$log"
  # Only retry a system launcher failure, never an application crash or a
  # missed callback. Each probe runs once so the evidence stays independent.
  grep -q 'FBSOpenApplicationServiceErrorDomain, code=5' "$log" || return 1
  echo "::warning::SpringBoard failed before $1. Waiting for a fresh launcher."
  xcrun simctl shutdown "$DEVICE"
  xcrun simctl bootstatus "$DEVICE" -b
  xcrun simctl ui "$DEVICE" appearance light
  xcrun simctl launch "$DEVICE" com.studygram.app -StudyGramScene "$1"
}
xcrun simctl install "$DEVICE" "$app"
data=$(xcrun simctl get_app_container "$DEVICE" com.studygram.app data)
for scene in inbox channel connect settings; do
  xcrun simctl ui "$DEVICE" appearance light
  launch_scene "$scene"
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
# A separate process for each test prevents CXProvider state leaking across trials.
# The dropped callback is deliberate. The other two actually call CXProvider.
probe() {
  local mode="$1" base="$data/tmp/probe-$1" f
  echo "Checking $KIND $mode"
  SIMCTL_CHILD_STUDYGRAM_TEST_INCOMING="$mode" xcrun simctl launch "$DEVICE" com.studygram.app -StudyGramScene inbox
  for step in {1..185}; do
    if test -s "$base-reported" || test -s "$base-unavailable"; then break; fi
    sleep 1
  done
  if test -s "$base-reported"; then
    sleep 2
    xcrun simctl io "$DEVICE" screenshot "$RUNNER_TEMP/previews/$KIND-$mode-system.png"
    for step in {1..28}; do
      if test -s "$base-ended"; then break; fi
      sleep 1
    done
  elif test -s "$base-timeout"; then
    # Observe any late completion and the actual recovery dialog.
    for step in {1..24}; do
      if test -s "$base-visible" && (( step >= 10 )); then break; fi
      sleep 1
    done
    if test -s "$base-visible"; then
      sleep 1
      xcrun simctl io "$DEVICE" screenshot "$RUNNER_TEMP/previews/$KIND-$mode-fallback.png"
    fi
  fi
  for f in "$base"-*; do
    if test -s "$f"; then echo "$(basename "$f") $(cat "$f")"; fi
  done
  xcrun simctl terminate "$DEVICE" com.studygram.app
  if ! test -s "$base-validated"; then echo "::error::No $mode invitation";return 1; fi
  if [[ "$mode" == dropped ]]; then
    test -s "$base-timeout" && test -s "$base-visible" && test -s "$base-fallback" || return 1
  elif test -s "$base-reported"; then
    test -s "$base-ended" || return 1
  elif test -s "$base-timeout"; then
    echo "::notice::$mode timed out on Simulator. Real CallKit acceptance remains unverified"
    if [[ "$mode" == studygram ]] && ! compgen -G "$base-rejected-*" >/dev/null; then
      test -s "$base-fallback" && test -s "$base-visible" || return 1
    fi
  elif test -s "$base-unavailable"; then
    echo "::notice::$mode was declined by the system"
  else
    return 1
  fi
}
failed=0
if [[ "$KIND" == iPhone ]]; then
  probe studygram || failed=1
  probe default || failed=1
fi
probe dropped || failed=1
xcrun simctl shutdown "$DEVICE"
exit "$failed"
