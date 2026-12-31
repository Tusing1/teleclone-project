# StudyGram 2.1 for iPhone and iPad

The App target packages the same React screens and bundled assets as Android. The branch is for development. Unsigned simulator and arm64 builds are supported. See [Apple release checks](../docs/studygram-apple.md) for the signing, notification and device checklist.

## From a clean checkout

Use Node 22 or newer and install the pinned dependencies. Run from the repository root.

```sh
npm ci
node --test tests/*.test.mjs
npx tsc -p tsconfig.app.json --noEmit
npm run mobile:build
npx cap sync ios
node scripts/prepare-mobile.mjs --after-sync
```

On a Mac with Xcode and the iOS SDK installed, open `ios/App/App.xcodeproj`, resolve the Swift packages and run the App scheme on iPhone and iPad simulators. An unsigned simulator build can also run from the repository root.

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Confirm the team and bundle identifier before creating any signing profiles. Keep signing material, Apple keys, mail passwords, database service credentials and real user sessions out of automated previews. The signed-in simulator scenes inject a fictional session into the unsigned simulator product only. The bundled app connects to existing services. Use dedicated test accounts for any authenticated device tests.

## What to verify

- Check launch and restart with and without connectivity. Verify dynamic text, keyboard, safe areas, portrait, landscape and iPad multitasking.
- Exercise Connect with a sample quiz. Check copy, cancel and share on both form factors. Verify the iPad popover has an anchor.
- Save a multi-part PDF and an audio file. Reopen offline after relaunch. Interrupt a replacement and check the original. Switch accounts and confirm the first account's files stay private. Automatic cache entries should remain disposable.
- Exercise app lock cancellation, passcode fallback and app switcher privacy. Confirm private chats open after relaunch. Verify that a failed Keychain read never replaces a chat key.
- Schedule a reminder and verify cancellation and sign-out. Confirm that denying notification permission still leaves an in-app reminder.
- With permission, test a regular call before trying the optional lecture. Switch audio outputs, minimize, read a PDF and recover from network interruption. Check background playback, headset controls and interruptions on hardware. No channel broadcasts in automated checks.

## Before distribution

- Apple push registration, direct CallKit calls and verified links require a provisioned device, separately deployed sender and physical testing. Android notifications remain on their existing path.
- The optional lecture worker's exact iOS origin is included in this branch. Deploy that worker separately after review. Regular calls stay first.
- Check device support for legacy WebM, AAC voice notes, background WebRTC and offline playback. Confirm privacy disclosures, the required-reason manifest, permissions and the current App Store submission requirements before release.
- Browser layout demos use fictional conversations. They do not prove native behavior or Apple approval.
