# StudyGram for iPhone and iPad

## Preview and release boundaries

The iOS branch keeps ordinary StudyGram calls first. The optional lecture remains separate. The public preview workflow uses an isolated backend address, no user credentials, and no signing. Its screenshots only show signed-out screens. Device compilation alone cannot verify notifications, account access or background audio.

The simulator and default installs have no remote push configuration. Planner reminders use local notifications. On a signed, enabled build, Settings → Notifications offers opt-in Apple alerts. A call alert opens StudyGram for review. The user must choose Answer or Join. This version uses ordinary Apple notifications. It does not present the system phone screen, register PushKit or answer under the lock screen. A silent clear signal is best effort. Opening an older invitation verifies current access and call state. A closed or expired call can open chat history only.

## Reproduce checks without an Apple account

From the repository root with Node 22 and dependencies installed, run the following commands.

```sh
node --test tests/*.test.mjs
node apple-push/test-database.mjs
node android-push/test-database.mjs
npx tsc -p tsconfig.app.json --noEmit
bash -n scripts/apple-archive.sh
```

For a separate 300-recipient rehearsal run `node apple-push/test-runtime.cjs` with Miniflare 4 and a compatible workerd binary available. It intercepts all external requests and checks each synthetic alert and duplicate ticket. This measures routing, not APNs capacity.

The database checks use in-memory PGlite and a simulated network queue. Tests use fictional users and synthetic provider keys. For the Apple SDK build, use the StudyGram iOS Simulator workflow. It compiles a Swift route test on each Mac, launches the app on iPhone and iPad, and checks a separate unsigned arm64 device build. The workflow never publishes to Apple.

## When an Apple membership is available

1. Register an available explicit iOS bundle ID in the developer account. The current simulator ID is a development choice. Confirm the App ID prefix from the provisioning profile separately from the team ID. Enable Push Notifications and Associated Domains. Use a Mac signed into the appropriate Xcode team. Keep provisioning profiles, Apple credentials and private keys outside Git, chat, app assets and public CI.
2. On a review branch set APPLE_APP_PREFIX and APPLE_BUNDLE to public identifiers from the Apple registration. Run `node scripts/apple-links.mjs generate`. Review the generated public association and the content-type rule. Preserve the Android assetlinks file and both Android packages. Publish only the reviewed website changes with the owner's approval. Run `node scripts/apple-links.mjs verify` to check both hosts for exact JSON over HTTPS without a redirect. Apple caches associations, so test on fresh installs too. Test profile, invitation and quiz links from Notes, including the compact fragment. Login and password reset must remain browser flows.
3. Review the privacy policy and App Store data disclosure before enabling the sender. Explain Apple and Cloudflare processing of device tokens and pseudonymous identifiers, muted room settings and registration retention. Review Apple signing, privacy manifests and export compliance for the actual build. The optional lecture needs the reviewed worker configuration for the iOS origin before a live test.
4. Prepare the isolated Apple sender below. Use a development signed build on dedicated devices first. In the App target set DEVELOPMENT_TEAM, PRODUCT_BUNDLE_IDENTIFIER, CODE_SIGN_ENTITLEMENTS=App/StudyGram.entitlements, STUDYGRAM_APS_ENVIRONMENT=development and STUDYGRAM_APNS=sandbox. Never bundle an APNs signing key. Do not use the unsigned GitHub build for distribution.
5. After the development checks, prepare an App Store Connect record and signing assets. On the Mac set APPLE_TEAM, APPLE_APP_PREFIX, APPLE_BUNDLE and a new numeric APPLE_BUILD. Use only the public project URL and publishable key in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. Set APPLE_PUSH_READY=yes only after confirming the delivery path. Run `bash scripts/apple-archive.sh`. It uses an existing signing setup and exports to a new local folder. It checks the distribution signature, application identifier, production APNs entitlement and associated domains. This script does not upload. Review the final IPA and sign-off before submitting to TestFlight.

## Apple sender staging

Keep the Apple sender separate from Firebase and the existing notification worker. Confirm service capacity and the hosting provider's HTTP/2 connection to APNs with one sandbox device before inviting testers. Never use real students to check delivery.

- Use the dedicated configuration under apple-push. Configure the server-only secrets APPLE_P8 (the Apple APNs signing key), APPLE_TEAM, APPLE_KEY_ID, APPLE_BUNDLE, DB_PUBLIC (the project's public anonymous API key) and APPLE_CLAIM (a new random 32-byte secret encoded as 64 lowercase hexadecimal characters). Use an APNs key that supports the intended environments. Keep development and production credentials separate where required.
- Review apple-push/staged.sql against the current schema and apply first in staging. It is intentionally outside automatic migrations. It depends on security_member, study_blocks, conversation_participants, pg_net, calls and messages. Keep study_apple outside exposed API schemas. The sender table is empty initially. The resulting triggers exit without sending until configured.
- Configure exactly one private study_apple.sender row using the HTTPS endpoint of the dedicated worker ending in /deliver and the lowercase hexadecimal SHA-256 digest of the 64-character APPLE_CLAIM string. Never store the original secret in SQL. The worker receives only a single-use ticket and must authenticate to claim it. Alerts contain generic wording and event routing identifiers. A failed delivery is not automatically retried after a ticket is consumed.
- The active installation window is 60 days since refresh. Expired registrations are ignored and cleaned up on a later registration by that account. Per-installation mute preferences stay associated with that account until changed, the account is deleted or the room is removed. Registration removal during offline sign-out is best effort. The native app unregisters locally and checks the current account on every tap.
- To pause dispatch, remove only the private sender configuration after retaining a secure copy. If needed, disable only study_apple_message and study_apple_call triggers. Preserve user records and the Android delivery path.

## Hardware acceptance

Use two dedicated accounts with no student contacts. Check notification permission denied and granted, local reminders with alerts off, background messages, both sounds, muted chat, sign-out, account switch, app lock and expired alerts. Verify an alert cannot activate the microphone. Check a direct call and an invited class on Wi-Fi and a second approved network. Cover AirPods, earpiece, speaker, system interruptions and a PDF while listening. Test saved PDFs, notes and audio offline after relaunch. Verify the iPad share popover, split view, rotation, large text and keyboards. Recheck all of this on the TestFlight build, which uses production APNs.
