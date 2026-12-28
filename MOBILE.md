# StudyGram Android 1.2.0 release notes

This release is based on [teleclone-project](https://github.com/Tusing1/teleclone-project) including Lovable’s security updates through 827211e. Google Play submission is a separate step.

## Connecting and saving files

- Open the menu and choose **Share my profile**. Create a personal link, then copy it or use the Android share sheet. Anyone who receives a forwarded copy can sign in to see the linked name, username and StudyGram photo. Tap **Replace link** or **Turn off link** to invalidate the previous link. Existing requests and chats stay intact.
- Paste a received link under **Share my profile** or open it in a browser. Send a request and have the recipient accept in **Friend Requests**. A rejected request cannot be resent through the same account. Existing contacts, shared chat participants and pending requests can see limited identity information. Other users cannot browse a public directory. Phone lookup, swipes and referral credits are disabled. Prior balances and existing account data were preserved. Remove an old number in Edit profile.
- Update old clients. Close and reopen all previously open website tabs if an old browser copy shows a missing page for profile links. Do not clear site data to update.
- Choose **Save offline** in a viewer or download an audio file. Use **Downloaded** from the menu or Settings. Explicit downloads have no automatic expiry and stay in Android app-private files across restarts and in-place updates. The app does not request broad storage or contacts access. Opening Downloaded imports earlier saved copies from this installation when space permits. Automatic cached items can expire. The account budget is 1 GB or 5 GB. Free space, memory and format support still matter.
- Keep the phone locked when not in use. Offline copies are scoped to the last signed-in account on that device. Sign out before sharing a phone. Remove files in Downloaded to erase local copies. Clearing app data or uninstalling removes local files and may remove chat keys. Switching from preview to the Play app does not transfer downloads or keys. Web storage depends on the browser.

## Installation and signing

- StudyGram-preview.apk is a debug-signed Android test installation with package com.studygram.app.preview. Install it over the prior preview to preserve local chat keys. Avoid using the original preview, which could request link metadata from the custom domain with a session token.
- StudyGram-1.2.0-play.aab uses com.studygram.app, version code 3, minimum SDK 24 and target SDK 36. Its signature was checked with the new upload key, and bundletool validated the bundle. It is for Play testing after the security review. It cannot be installed directly by tapping it.
- This is an installed Capacitor 8 app with the React interface bundled locally, Android Java services and an embedded WebView. It works without a browser installation. Live chat and sign-in require a network connection.
- Preview and Play installations have separate local data. Under Settings → Private chat key, create an encrypted backup on a device that already reads the chats. Save the encrypted backup and recovery code separately. On the new device, sign in to the same account and restore both. No support agent needs either one. Keep the original browser data and device.
- The upload key is outside this archive in the Windows user folder under StudyGram-signing. Keep it private. Its generated password is encrypted for the current Windows user. The Backup-StudyGram.ps1 helper takes a new .p12 destination and interactively prompts for a separate password. Make and verify an independent encrypted backup before relying on the key. Copying only the Windows password file to another computer will not restore it. See [Play App Signing](https://developer.android.com/studio/publish/app-signing).
- The Firebase Android client file and signing material are omitted from the source. Both copies of google-services.json in Downloads matched the client file used. Place one at android/app/google-services.json before rebuilding. The signing key is unrelated to this file.

## Live services

[Lovable Cloud](https://lovable.dev/projects/dbf08cab-e16f-4f05-bdd5-95fcc19c7c7b?view=more&subview=database) manages Supabase project plhzfgfrlxywxaccewyh. The website and Android apps point to that project. No backend migration is needed. The five SQL migrations dated 20261228 were applied in the Lovable SQL editor. Do not replay them on this database. Check migration history before deploying through a CLI. The final two changes turn on private profiles, remove the interim signup and phone helpers and enable personal links. Keep Lovable’s selected-security fixes in place.

Firebase project studygram-21ce2 has production and preview Android clients. The studygram-android-push Worker uses an FCM-only service account and no Supabase admin key. Rotate the sender credential before 28 December 2027. Use android-push/deploy.ps1 with Wrangler on PATH for future sender updates. Only the explicit -Publish switch deploys. The root Cloudflare configuration targets the website. The public origin is https://studdybuddyapp.com. Mobile link summaries stay on device.

## Notifications and calls

Choose Settings → Android notifications and enable alerts on each phone. The app asks for notification permission and registers only after opting in. The database queues a short-lived one-time delivery ID after an eligible event. The sender redeems it for eligible devices. Firebase receives device tokens and generic identifiers, without names, message text or file content. A tap opens the chat after membership checks. It never accepts a call or starts the microphone automatically. A foreground service supports ongoing joined audio sessions. Delivery is best effort. No automatic retry after a redeemed ticket fails. Inactive installations are skipped after 60 days without refresh.

The sender previously completed a zero-recipient round trip. No live test messages, notifications or calls were sent. Regression tests use synthetic users in isolated PGlite. The Android emulator tests use sample files and no personal accounts. These checks do not establish delivery or voice quality on real phones.

## Release checks

The production npm audit returned zero findings after updating Capacitor to 8.7.2, React Router DOM to 7.18.8 and Zod to 4.6.7. The full audit still identified 17 moderate issues in the development toolchain. No high or critical results remained in that audit. The Android release lint report had no errors and 28 warnings, mostly about icons and unused resources. These are separate from Lovable’s database and code review.

The database metadata after activation showed one owner-only profile read policy and no phone column on the limited view. The referral insert policy was absent, all client insert privileges on rewards were removed and the award trigger was disabled. The old ContactsDialog was removed from the source. Reconcile any remaining historic findings with the current policies. The local checks included 126 automated tests, TypeScript, a web build, a native build and a separate isolated delivery simulation. No real account data was used in the authorization tests.

## Before Play release

1. Review the [Lovable report](https://lovable.dev/projects/dbf08cab-e16f-4f05-bdd5-95fcc19c7c7b?view=more&subview=security-findings) against the current database. Profile reads must remain owner-only, referral writes blocked, the award trigger disabled and phone lookup absent. Confirm app-private downloads and the release build on real devices.
2. Assign a reviewer to study_reports and study_deletion_requests in Lovable. The app records requests for manual processing. It does not automatically delete accounts. Define identity verification, deletion and backup retention procedures. Remove related storage objects as well as database records when fulfilling approved requests. Check that account deletion does not leave orphaned media.
3. Verify the draft privacy, child safety, reporting and deletion disclosures against actual operations. The public [privacy policy](https://studdybuddyapp.com/privacy) and [deletion instructions](https://studdybuddyapp.com/delete-account) must stay accurate. See [Google Play user data](https://support.google.com/googleplay/android-developer/answer/10144311), [account deletion](https://support.google.com/googleplay/android-developer/answer/13327111), [user-generated content](https://support.google.com/googleplay/android-developer/answer/9876937) and [child safety](https://support.google.com/googleplay/android-developer/answer/14747720).
4. Test with two consenting accounts on real phones. Cover sign-up links, app updates, invite codes, existing and new encrypted chats, key restore, downloads, denied permissions, locked-screen notifications, expired calls, two-way audio, mute and leave, sign-out, switching accounts, blocking and report handling. Verify the new app's sign-up redirect is accepted by the live auth settings. Confirm existing web clients still initiate direct chats. Test delivery on networks that require an audio relay.
5. Back up the upload key, confirm Play package ownership, set up Play App Signing and complete applicable Play Console data safety, app access, content, audience, foreground service and testing declarations. Keep production rollout paused until verified.

## Rebuild

With Node 22.16 or newer in the 22.x line, JDK 24 and Android platform 36 installed, restore the Firebase client file and set JAVA_HOME and ANDROID_HOME. From the project root run

    npm ci
    node --test tests/*.test.mjs
    npx tsc --noEmit -p tsconfig.app.json
    npm run mobile:sync
    cd android
    .\gradlew.bat :app:assembleDebug :app:bundleRelease

Gradle produces an unsigned release AAB. Use the separate Sign-StudyGram.ps1 helper with -Bundle and -Output to sign a new file under the same Windows account. Increase the version code before an update. The database simulation in android-push/test-database.mjs uses @electric-sql/pglite as a separate development dependency and runs from the project root. The iOS scaffold requires a Mac, Xcode, Apple signing and separate push integration. It was not built or signed here.
