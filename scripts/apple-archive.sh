#!/bin/bash
# Local Mac only. Never sends an archive to App Store Connect.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]] || { echo 'A Mac with Xcode is required.' >&2; exit 1; }
[[ "${APPLE_TEAM:-}" =~ ^[A-Z0-9]{10}$ && "${APPLE_APP_PREFIX:-}" =~ ^[A-Z0-9]{10}$ ]]
[[ "${APPLE_BUNDLE:-}" =~ ^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+){2,}$ ]]
[[ "${APPLE_BUILD:-}" =~ ^[1-9][0-9]*$ ]]
[[ "${APPLE_PUSH_READY:-}" == yes ]] || { echo 'Verify the private sender and registration in development first.' >&2; exit 1; }
[[ "${VITE_SUPABASE_URL:-}" == https://plhzfgfrlxywxaccewyh.supabase.co && -n "${VITE_SUPABASE_PUBLISHABLE_KEY:-}" ]]
node scripts/apple-links.mjs verify
out="$HOME/Library/Developer/StudyGram/Build-$APPLE_BUILD"
mkdir -p "$(dirname "$out")"
mkdir "$out"
npm run mobile:build
npx --no-install cap sync ios
node scripts/prepare-mobile.mjs --after-sync
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out/StudyGram.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM" PRODUCT_BUNDLE_IDENTIFIER="$APPLE_BUNDLE" CURRENT_PROJECT_VERSION="$APPLE_BUILD" \
  CODE_SIGN_ENTITLEMENTS=App/StudyGram.entitlements STUDYGRAM_APS_ENVIRONMENT=development \
  STUDYGRAM_APNS=production STUDYGRAM_CALLKIT="${STUDYGRAM_CALLKIT:-off}" archive
# Xcode replaces development entitlements with the distribution profile during export.
cat > "$out/options.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>teamID</key><string>$APPLE_TEAM</string>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>export</string>
<key>signingStyle</key><string>automatic</string>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$out/StudyGram.xcarchive" -exportPath "$out/export" -exportOptionsPlist "$out/options.plist"
ipa=("$out/export/"*.ipa)
[[ ${#ipa[@]} == 1 && -f "${ipa[0]}" ]]
ditto -x -k "${ipa[0]}" "$out/inspect"
apps=("$out/inspect/Payload/"*.app)
app="${apps[0]}"
codesign --verify --deep --strict "$app"
codesign -d --entitlements :- "$app" > "$out/entitlements.plist"
value() { /usr/libexec/PlistBuddy -c "Print :$1" "$out/entitlements.plist"; }
[[ "$(value application-identifier)" == "$APPLE_APP_PREFIX.$APPLE_BUNDLE" ]]
[[ "$(value aps-environment)" == production ]]
[[ "$(value com.apple.developer.associated-domains)" == *"applinks:studdybuddyapp.com"* ]]
[[ "$(value com.apple.developer.associated-domains)" == *"applinks:www.studdybuddyapp.com"* ]]
[[ "$(plutil -extract StudyGramAPNs raw "$app/Info.plist")" == production ]]
[[ ! -e "$app/simulator-fixture.js" ]]
if [[ "${STUDYGRAM_CALLKIT:-off}" == enabled ]]; then
  [[ "$(plutil -extract StudyGramCallKit raw "$app/Info.plist")" == enabled ]]
fi
echo "Distribution export checked at ${ipa[0]}. Nothing uploaded."
