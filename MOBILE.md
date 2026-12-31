# StudyGram Android 2.2.0 release notes

This release is based on [teleclone-project](https://github.com/Tusing1/teleclone-project) and includes the Lovable Cloud update for automatic chat setup. Google Play submission is a separate step.

## New in 2.2.0

- Tap a reply to find the original message. Android alerts distinguish messages, channel posts, discussion comments and replies. Older quoted text may have no original message link.
- Room owners can enable Protect content. Updated Android apps shield protected rooms and limit copying and sharing for members. Offline reading stays available. Older clients, external cameras and existing copies remain outside these controls.
- In Calls and recordings, compare short local teaching samples. Use Quiet room for teaching to reduce microphone processing. Use the headphones option only with headphones connected to avoid echo.
- Play Medical Match offline from the sidebar or empty chat list.

## New in 2.1.0

- PDFs open in a clean reading view. Tap Tools for search and zoom. Open Study Mode to bookmark a page, highlight an area or keep a private note. Notes and highlights stay on this device. Search works offline on text PDFs. Scanned images need a text layer.
- During regular group and channel audio sessions, the host can select Share page in a class PDF. Students open the same file and choose Follow. A file identifier and page number travel over the class connection. Stop following to read independently. The separate Cloudflare lecture pilot is unchanged.
- Tablets can keep the chat list beside a conversation or PDF. Larger desktop windows add class materials, live audio and access to saved items. Expand the reader for extra space.
- Reopen Connect or the same quiz invitation on this device to resume unfinished work within 24 hours. Friend request updates use private real-time events with a periodic refresh if an event is missed.
- Regular calls retry after an interruption using the existing session. A stalled incoming audio check also runs on direct calls. The app does not reopen a microphone for these retries.
- Tap Save offline again after an interrupted download. Files up to 50 MiB can resume within 24 hours when the server confirms an unchanged file and supports partial downloads. Other files restart from the beginning.

## New in 2.0.1

- Share short StudyGram links for profiles, quizzes and channel invitations. The p, q and i routes keep invitation codes in the URL fragment. Full original identifiers are recovered on the device. Older profile, quiz and invitation links remain supported. Copying or forwarding an outside link keeps its full destination.
- Quizzes are for new contacts. Existing friends get an explanation and a shortcut to contacts. The request screen includes the guest's username, a badge for a quiz pass and a refresh button.
- The quiz editor keeps the create button in reach, and the download checklist brings the next action into view. Original book illustrations appear on sign-in and empty screens without a separate image download.

## New in 2.0.0

- Open **Connect** to try a practice quiz, share a profile or create a quiz with 3 to 6 questions. Choose the answers that fit your study habits and how many must match. Share only with people you want to invite. You can replace or turn off your link. It expires after seven days.
- Each guest signs in. The server checks their answers and keeps the result and attempt time without keeping their answers. A match lets a guest send a friend request. The owner still chooses whether to accept. Guests who miss the cutoff can retry after 24 hours. Independent profile links continue to work.
- **Settings → Storage and downloads → Move my downloads** creates an optional seven-day checklist for the same account. It keeps up to 500 message IDs. Open it on the other installation and choose **Save offline** for each file. This uses data and rechecks access. Keep the preview installed for local downloads, PDF notes, drafts and unavailable originals.
- Signing out warns about pending work and offers **Review outbox**. Interests are optional. Regular calls remain the default.

### Connect operations

The database migration is in `supabase/migrations/20261229195218_studygram_connect_quiz.sql`. Apply once before rolling out clients. Check for the two RPCs and the active hourly `studygram-connect-expiry` job in the database first. The Lovable production database already has them. Expiration is enforced when reading a list, independent of hourly cleanup. Administrators should review `study_privacy.connect_reports` alongside message reports. Reports are stored for review and do not send an email.

Preview App Links are verified using the preview certificate. After Play App Signing is available, add a separate `com.studdybuddyapp.studygram` entry with the SHA-256 fingerprint from the Play app signing certificate to `public/.well-known/assetlinks.json`. Preserve the preview entry. Verify quiz, profile and invitation links from a Play test installation on both hostnames. The upload certificate does not establish this association.

## New in 1.9.9

- Offline text messages go into an encrypted outbox. They retry in order when the same account is online with the app open. The offline reader requires confirmation after signing in. Attachments still need a connection. Signing out removes pending work.
- Diagnostics stays local by default. Sharing sends only a failure category, platform and release. Android 11 and later can identify a previous crash or unresponsive exit on restart. The separate diagnostics service keeps 30 days of daily counts.
- The optional lecture pilot recovers listeners stuck establishing a connection. Regular calls remain the default.
- Recovery links still work. The email code option remains hidden until a successful separate mail test and server activation. Never place mail credentials in the app.

## New in 1.9.8

- The optional lecture pilot retries failed listening connections after a fresh permission check. It keeps the same seat, leaves other audio running and never opens a new microphone to recover. Leaving cancels pending repairs. A failed microphone connection stops capture.
- Regular calls remain the default. [Classroom simulations](lecture/loadtest/README.md) include 25, 100 and 300 students. The live pilot remains limited to 12 seats.
- The preview can update 1.9.7 in place. Its package remains separate from Play. Do not uninstall it to test the Play build.

## New in 1.9.7

- Password reset opens the StudyGram website on Android. Each new request pairs a temporary verifier in the original browser with the emailed code. Continue on the same browser or enter the code on the original request page. Never share the code with support. Older recovery links remain supported.
- Public storage now rejects client listing, replacement and deletion. Before reading older chat attachments over the network, the updated app checks access to an existing post. Saved downloads, reading progress and annotations keep their original identifiers. Shared files can still open through another eligible chat.
- The original public URLs still open directly outside the app by owner choice. Do not treat them as private. All 64 earlier URLs returned their expected sizes. The live inventory has 66 objects, including two newer uploads. The 40 original message references still match.
- Keep both preview installations in place. The Play package is separate and requires its own sign-in and local downloads. Run the internal track with test accounts before considering a public release.

## New in 1.9.6

- After a chat opens and the server acknowledges it, Android dismisses the matching message alert. A newer message, a different account and an incoming call keep their own alerts. Read ticks still require a visible message in a direct chat.
- Android checks membership when an alert is queued and again before releasing it. Web call invitations check active recipients, including restrictions inherited from a parent channel. Web notifications use generic text.
- Updated clients fetch new private files with the current sign-in. The app checks saved copies first. A network open can take longer for large files while the content downloads. Older apps can still issue temporary links that work until expiry. The original public uploads and profile photo links are unchanged.
- Automatic picture previews are limited to approved study and video sites. Other links keep their destination and show a basic card. Encrypted chats still require a tap to request a picture.
- The two-way chime and read-tick checks, double-pulse rings and active call through Settings were verified on both phones with 1.9.5 before the changes above. No extra calls or messages were used for the automated checks.
- Keep the preview installed. Back up device keys separately. The Play package has its own storage. Verify a real password reset and complete the legacy file review before a public release.

## New in 1.9.5

- Direct chats use a single tick for sent and two green ticks for read. An updated recipient device confirms visible, readable messages while online. Clearing a thread, a hidden app and a closed chat do not send receipts. Offline views keep the last confirmed state. Old receipts are unchanged.
- Profile pictures preview before saving. Older picture links remain available. New private uploads require a visible reference in a shared chat even for the uploader. Previously saved files stay available. A successful save confirms the server row and updates the displayed photo. Returning to the inbox refreshes contact pictures.
- The audio check and voice message recorder wait during calls and lectures. A call starting during a voice note cancels the unsent recording. Public help and privacy pages open separately during calls. Private profile links wait until the session ends. Regular calls remain first.
- Image bubbles and the full viewer can save pictures to Downloaded. The saved label appears after storage confirms the write. Missing offline audio and PDFs explain when a connection is needed. The opening screen uses the StudyGram mark, respects reduced motion and adds no artificial delay.
- Android uses a short message cue and a double pulse for calls and live classes. Call alerts use high priority. Android permissions, sound preferences, customized notification categories and Do Not Disturb still apply. A finished session clears its invitation silently.
- Signup no longer creates login streaks. The 163 existing records are kept outside app access. Reminder sending is disabled. The unused AI usage counter is limited to the server. Recording controls are reserved for the host. Either participant can end a direct call.
- Keep the preview installed to retain downloads and device keys. Public rollout still needs the launch checks below.

## Changes in 1.9.4

- Channel owners control settings and roles. Active moderators retain posting, pinning and moderation rights. New linked discussions require an empty group controlled by the same owner. Leaving a channel also removes the corresponding discussion membership.
- Group creation and adding participants use accepted contacts. Existing chat histories and participant lists were preserved. Invite codes still let a person choose to join.
- Emoji totals are grouped on the server and refresh while the conversation is open. Other members’ individual reactions and read receipts stay private. Older clients may show only their own reactions until updated.
- Message and attendance times use the server clock. Membership, contact and admin checks run inside database transactions. Tests use isolated synthetic data for access rules.
- The self-service deletion request was tested with a disposable account and fulfilled by an administrator. Recovery email links still need a verified end-to-end test. One older encrypted message in the test chat was unavailable on both devices. The real accounts and previous uploads were preserved.
- The playback service now handles immediate stops and clears late notifications without removing the next track’s controls. Both phones retained three original offline downloads each.
- Legacy direct chats and Saved Messages use the signed-in account and the same transactional setup as the current app. A moderator must be active and use their own identity. Senders cannot change a recipient’s unread flag. Web call invitations check current authority before looking up delivery subscriptions.
- Both invitation lookup and redemption now reject links from banned creators. Call signals use server time. Clear chat hides older server messages, reaction totals and private file references for that member. New messages and other members’ access remain. In 1.9.4 owners retained access until the stricter membership check described above rolled out. Previously issued file links can last up to 30 minutes. Downloaded copies and legacy public URLs are unchanged.
- Scheduled calls can be cancelled normally. Cancelled schedules are hidden from the app, including from moderators.
- 189 automated checks, 17 Android tests, TypeScript and release lint passed. The signed bundle validated, and its generated packages opened to sign-in in airplane mode.
- Keep the preview installed. The Play package has its own downloads and key storage. Do not roll out publicly until the remaining launch review items are addressed.

## New in 1.9.3

- New chat uploads use a private bucket. Access follows ownership or a conversation where the file was shared. A separate temporary link is used to open an online copy. Existing public links still work and keep the same local identifiers. Update both people in a chat before trying a new attachment. Older readers cannot reliably open the new private paths.
- Android uses a device keystore to protect chat keys. A migration reads the protected copy back before replacing the original. Keep app data and any existing key backups. Clearing storage, uninstalling or switching from the preview package to the Play package will not transfer private keys or files.
- Forgot password sends a link to the registered email. The recovery session is kept in memory and separate from the inbox. Deletion requests show their submission date. Support, privacy and safety inquiries use support@studdybuddyapp.com, with nursesrevision@gmail.com as a fallback.
- The chat handlers limit actual request bytes and use updated validation. Streak reminders require a separate scheduler secret. Verify the revisions in Lovable before relying on them. Never put the scheduler credential in an app build.
- 181 automated checks, 16 Android emulator tests, TypeScript, release lint, the signed bundle and offline sign-in passed. Both preview installations preserved three existing downloads each. The 64 older uploads are still public by link. A separate migration and an access review are needed before closing that legacy route.

## New in 1.9.2

- Channel history stays inside the message list. The TECNO administrator and Samsung subscriber both showed all 18 loaded posts after installing this build. The old display error had shifted posts above the visible screen.
- Long-press an inbox row, message, link card or post for options on a phone. Desktop and keyboard users can still use the menu buttons. The conversation header keeps its own actions. Tap 1× for playback speed. Audio labels hide the WebM extension without renaming files.
- Shared web links show the original destination and a compact preview. Eligible public pages can provide a title, picture or icon. The actual Nurses Revision image and title appeared on both phones. Data saver skips the lookup. Encrypted messages require a tap to request a preview. Only non-encrypted previews are saved locally. A site that blocks previews or has no usable picture gets a letter tile.
- 175 automated checks and 14 Android instrumented tests passed. Checked 320, 361 and 384 pixel layouts, long-press, offline thumbnail reuse, PDF highlights, double-tap zoom and offline audio playback. The signed bundle validated and opened to sign-in from its generated test packages in airplane mode.
- Production rollout still needs a private attachment migration, recovery and deletion testing, security review and Play-distributed device testing. Managed database backups were visible on seven consecutive days. Verify independent file backups and a restore separately.

## From 1.9.0

- Direct chats, channels and forwarded messages use compact layouts, common actions, media previews and a recipient confirmation step. Hold a message or use the options button. Tapping the audio bar opens a player with 15-second skips, seeking, playback speed, offline saving and a link back to the chat.
- Audio picks up the track length when metadata becomes available. New voice notes can also use the sender’s recorded duration. Unknown lengths stay unmarked until available. The player never substitutes the downloaded fraction for the total.
- Saved offline now waits for storage verification. Open Downloaded to find your files. A freshly saved copy is checked for the expected byte count. Keep app data intact. Automatically cached copies can expire.
- Double-tap to zoom into a PDF or image and repeat to zoom out. Drag horizontally with Highlight to mark a line. Changes save automatically. Save reads the stored notes back for confirmation. Reopen the same PDF on this device under the same account to see your work. Annotations are separate from the original PDF and do not transfer when you share it.
- Opening the latest message clears the inbox badge for that preview. A newer arrival can show a new badge. Online read updates continue after leaving the chat. An offline device cannot send a receipt until connected.
- Open Call history in the sidebar. Private chat history shows incoming, outgoing, missed and unanswered calls. Duration uses the overlap of both participants’ stored attendance times. A new end entry follows the original channel or group livestream announcement, with duration when available and no additional push. These entries depend on the available call records. Clearing a chat also hides older calls from that thread.
- The regular WebRTC calling service stays first. The optional lecture pilot combines membership and room checks and waits for changes. [Local capacity tests](lecture/loadtest/README.md) covered 25, 100 and 300 students. The live limit stays at 12 total seats and 15 minutes.
- Both Android previews were installed in place and verified against the APK. The signed bundle passed validation and its generated test packages opened to sign-in in airplane mode. All 14 Android emulator tests passed. A separate write, force-stop and read test recovered the saved file from app storage.
- 168 automated checks passed. In an isolated mobile browser test, a synthetic PDF, saved highlight and 42-second audio file reopened after blocking file downloads. Double taps, the audio menu and local seeking passed. No messages, calls or announcements were sent to students during this update.

## From 1.8.2

- The regular phone button still uses the existing WebRTC service with Metered TURN. Only a deliberate choice of Lecture pilot uses Cloudflare. The live room stays limited to 12 people including the teacher and 15 minutes.
- Students on a shared network get separate account limits. Lecture audio setup can run concurrently, and unchanged attendance checks now return much less data. The app can recover an interrupted guest subscription and respects a withdrawn invitation during audio setup. Ending a session avoids redundant leave requests and retries cleanup in batches.
- Local simulations passed for 25, 100 and 300 students plus the teacher, including two invited students speaking. See [methods and results](lecture/loadtest/README.md). No live class was created for this test. Internet quality, service capacity and real costs at these sizes remain unverified.
- 157 automated checks and 14 Android emulator checks passed. The signed bundle validated and the app launched offline from its generated test APKs. Both physical phones received the matching preview update in place.

## From 1.8.1

- Open a lecture from a PDF using the reader toolbar. The lecture now opens above the document. The down arrow or Android Back returns to the same page. A teacher can mute and end the session from the reader. Ending leaves the PDF open.
- A standard HTTPS Google Meet code shared in a group or channel becomes a Join Google Meet button. The meeting opens externally in Meet or a browser. Android can offer a choice of apps. The shortcut strips query parameters and only passes the meeting code. No Google sign-in, authorization or purchase is needed by StudyGram. Google’s own access rules and meeting limits apply. Opening the shortcut while in a StudyGram call prompts you to finish the call first.
- The phone button still uses StudyGram’s regular WebRTC service with Metered TURN available. Neither the optional lecture pilot nor an external Meet link can take over a regular call.

### Two-phone live checks

The first consented pilot used the TECNO microphone and Samsung listener. The listener confirmed continuous clear audio with the five-page study PDF, on the Home screen and after resume. A speaking invite and its revocation left the listener’s microphone off. Expanding the controls from the PDF revealed a layering issue.

After the fix, both phones opened the reader, moved to page two, opened lecture controls, then returned to the PDF using the down arrow and Android Back respectively. The listener confirmed continuous clear audio. The teacher muted and ended the lecture from the reader. Both audio services stopped and both PDFs stayed on page two. No lecture was recorded. Class questions and guest publishing were tested with simulated clients only. The optional Meet shortcut was checked with a sample code and Android intent resolution. No real Google meeting was opened.

## From 1.8

- Regular calls remain on WebRTC with the existing Metered TURN relay. Open a live channel or group to join muted. Version 1.8 changed the original session notice to Ended. In 1.9.0 the timeline keeps both events. Older ambiguous posts stay neutral. Reconnect to check the final server state. The end entry in 1.9.0 requires no additional message or audible alert.
- Hosts can choose End session for everyone or leave the room running. Recent calls show the channel or group name and the time you attended. Joining late no longer counts as missing a call. Upcoming calls is in the conversation menu and uses local time. Admins start the call manually.
- Lecture pilot is an optional separate Cloudflare service. It never takes over an existing call. Open the group or channel menu and select Lecture pilot. The designated teacher must be an admin or owner. Start with the microphone on. Members join as listeners from the same menu, without an automatic alert. Up to two guests can opt in to speaking. Invite, revoke or remove questions from the session. The last 25 questions are visible until it ends.
- This trial allows 12 people including the teacher, 15 minutes and four starts per UTC day. Cloudflare charges for usage above its shared allowance. See [pilot operations](lecture/README.md). The larger tests in 1.8.2 were local simulations. Continue using an established service with sufficient capacity for full classes.
- The new service was checked with an empty connection without publishing audio. Two simulated clients exercised the speaking invitation, questions, revocation and teardown. Network handoff, long background sessions and classroom load still need testing.

### 1.8 preview checks

The TECNO and Samsung both installed the verified preview update in place. Each displayed five ended notices in Nurses Revision. The TECNO showed the teacher’s start option and the Samsung showed the waiting screen. Upcoming calls showed the schedule button only on the administrator phone. Both returned to the channel without starting a lecture or microphone. The first availability check revealed a Cloudflare redirect compatibility issue. The deployed fix uses manual redirects and rejects non-success responses. The Lovable report returned no open findings during this review. It does not cover live lecture quality or certify Play compliance.

## From 1.7

- Minimize the session with the down arrow. Open a PDF or return to the inbox and keep listening. The reader shows the microphone state and has controls to mute, raise a hand or switch audio output on supported Android devices. Closing the document returns to the chat. Use Leave to disconnect, or End session for everyone as a host.
- Android channels and groups now offer earpiece, speaker and available headset routing. The PDF toolbar clears the Android status bar. An audio output change leaves the current PDF page open.
- Session notices show a live Join action only when the current room, starter and announcement ID match. Old notices remain in history without a flashing live indicator. The app does not need a second channel post to clear that status.
- Participant list refreshes no longer own the lifetime of a call. Reopening the app checks for a session ending or membership in the call being revoked. Playback controls only stop media they started.

### 1.7 device checks

Two short channel sessions were tested with consent. The TECNO hosted and the Samsung joined muted. The listener confirmed speaker and earpiece audio, including after leaving the channel screen. In the follow-up the PDF stayed open on an output switch. The listener still heard the session on the Android home screen, returned to page two and kept the PDF open after the host ended audio. Both foreground call services stopped. No recording was made. Both devices saved the five-page PDF. The TECNO passed the Android lock, unlock and restoration check. The Samsung did not have a secure screen lock configured, so the app correctly disabled that setting.

The final preview also includes a session notice change and a media startup correction tested locally after the two calls. The tests did not measure large classes, long background sessions, Bluetooth devices, cross-network handoffs or every manufacturer's battery settings. Force-stopping the app, terminating its process or losing connectivity may disconnect audio.

## From 1.6

- Send a text offline to queue it. Use the clock beside a draft to schedule it. Settings → Planner and outbox lists pending texts, comments and study reminders. Review, retry or cancel there. Attachments still require a connection. The original signed-in device must have StudyGram open and online to send queued or scheduled texts. The sender rechecks the conversation and encrypts direct text before delivery. A stable message ID prevents duplicates on retry.
- Text drafts save automatically on this device. Drafts, pending messages and reminder text use encrypted local storage. Signing out clears pending items and drafts. Internet access is needed for a first sign-in. Offline access without a usable session is read-only.
- Enable App lock under Settings on Android to require the phone’s own secure screen lock. Android 11 and later can also use supported strong biometrics. The lock protects this installation and hides its contents in recent apps. It starts off disabled.
- Hold an inbox row to pin it or assign a folder. On Android, Folder and alerts can mute message notifications for one hour, eight hours, a week or indefinitely. This leaves voice call invitations on. Settings are local to the current account and device.
- Storage and downloads → Data saver skips network attachment and link previews. Android’s optional unmetered Wi-Fi setting caches up to five recent small files or photos in the open chat. Search and sort Saved or Automatic copies. Choose Keep to promote an automatic copy or clear automatic copies without erasing saved downloads.
- Under Planner and outbox, use Study reminder for private reminders. Allow Android notifications to receive a generic background alert. Battery restrictions, reboot or force-stop can delay reminders. Web reminders need an open tab. Reopen StudyGram after restarting the device.
- In a PDF, use the bookmark, drag the highlighter across a passage, undo the latest highlight, or open Notes for a page-specific note and navigation. Notes and marks stay on this device for your account, independently of the downloaded file. They do not edit the original PDF or sync to other devices. Clearing application storage removes them.

## From 1.5

- Reopen the last chat or channel with its recent messages and refresh in the background. Back returns to the inbox. The last open conversation is remembered, but a previous call, dialog, draft or exact scroll position is not restored on a cold launch.
- Settings → Storage and downloads → Keep recent chats offline is on by default. The inbox and up to 60 messages for each of 20 recently saved conversations or comment threads are stored locally for up to seven days. These copies use a separate device encryption key. Signing out or disabling the setting clears them. Saved file downloads remain separate.
- Open a chat online once to populate its local copy. The device needs available storage. Offline data may be out of date until membership, edits and deletions sync. Never depend on this cache for a permanent archive. Keep the device locked when not in use.
- Registration and profile editing now use a bundled list of interests. Older clients receive the same 20 labels through a read-only list. The underlying database table is private. Lovable’s security check after this change showed no active or ignored findings.
- A local test with sample channel data displayed the saved post 63 ms after the test code started without any database response. A delayed server response replaced the old post, and the refreshed post survived another offline restart. These measurements exclude device startup and are not production latency claims.

## From 1.4

- The inbox filters fit across the screen. Use the archive icon on the right to open archived chats. The inbox, settings and chats share light and dark themes. Choose Find messages in a conversation to search loaded messages. Press Shift+Enter on desktop for a new line.
- Each signed-in installation creates its own private chat key locally. The server stores public keys. An updated sender includes a separate encrypted copy for each registered device. Update both sides before testing a conversation on a new phone. Each account supports its original key and up to seven additional devices. At the limit, the oldest additional registration expires.
- Earlier messages may be unavailable on a new installation. Keep the original device and its data to read those messages or transfer a supported backup. Turning on notifications does not transfer old history.

## Updated inbox and calls

- Hold a chat or tap the three dots for **Archive** and **Delete for me**. The Archived filter lets you restore chats. Deletion sets a personal history cutoff and hides the row until a new message arrives. It does not erase shared messages, leave a group, remove an offline file or retroactively clear copies in older clients. Update all your devices.
- Accepting a request now reuses the same direct thread on retries. If an older client created duplicates, this inbox groups both histories under one person. The underlying rows remain intact. The inbox requests one preview per conversation. Text previews of encrypted messages display a lock.
- An unsent text stays in the composer. Retry after reconnecting. Sign in online to set up private messaging automatically on this installation. If a recipient has no public key, have them open StudyGram while connected. Private text never falls back to plain text. Attachments and group posts do not have the same encryption coverage.
- In a direct call, use the audio selector on Android. Refresh the outputs after connecting a headset. Use the down arrow or Android Back to minimize, then open other chats. Tap Open to return. Do not close the app or sign out during a call.
- Android offers notifications after sign-in. Turn them on later in Settings if you skip the prompt. A joined microphone session has mute and leave controls. Audio played through the shared player has lock-screen controls on supported devices. A paused session expires after five minutes. The app still owns playback and closing it stops the player.

## Connecting and saving files

- Open the menu and choose **Share my profile**. Create a personal link, then copy it or use the Android share sheet. Anyone who receives a forwarded copy can sign in to see the linked name, username and StudyGram photo. Tap **Replace link** or **Turn off link** to invalidate the previous link. Existing requests and chats stay intact.
- Paste a received link under **Share my profile** or open it in a browser. Send a request and have the recipient accept in **Friend Requests**. A rejected request cannot be resent through the same account. Existing contacts, shared chat participants and pending requests can see limited identity information. Other users cannot browse a public directory. Phone lookup, swipes and referral credits are disabled. Prior balances and existing account data were preserved. Remove an old number in Edit profile.
- Update old clients. Close and reopen all previously open website tabs if an old browser copy shows a missing page for profile links. Do not clear site data to update.
- Choose **Save offline** in a viewer or download an audio file. Use **Downloaded** from the menu or Settings. Explicit downloads have no automatic expiry and stay in Android app-private files across restarts and in-place updates. The app does not request broad storage or contacts access. Opening Downloaded imports earlier saved copies from this installation when space permits. Automatic cached items can expire. The account budget is 1 GB or 5 GB. Free space, memory and format support still matter.
- Keep the phone locked when not in use. Offline copies are scoped to the last signed-in account on that device. Sign out before sharing a phone. Remove files in Downloaded to erase local copies. Clearing app data or uninstalling removes local files and may remove chat keys. Switching from preview to the Play app does not transfer downloads or keys. Web storage depends on the browser.

## Installation and signing

- StudyGram-2.2.0-preview.apk is a debug-signed Android test installation with package com.studygram.app.preview. Install it over the prior preview to preserve local chat keys. Avoid using the original preview, which could request link metadata from the custom domain with a session token.
- StudyGram-2.2.0-Google-Play.aab uses com.studdybuddyapp.studygram, version code 24, minimum SDK 24 and target SDK 36. Its signature was checked with the new upload key, and bundletool validated the bundle. It is for Play testing after the security review. It cannot be installed directly by tapping it.
- This is an installed Capacitor 8 app with the React interface bundled locally, Android Java services and an embedded WebView. It works without a browser installation. Live chat and sign-in require a network connection.
- Preview and Play installations have separate local data. Under Settings → Chat history backup, create an encrypted backup on a device that already reads the chats. Save the encrypted backup and recovery code separately. On the new device, sign in to the same account and restore both. No support agent needs either one. Keep the original browser data and device.
- The upload key is outside this archive in the Windows user folder under StudyGram-signing. Keep it private. Its generated password is encrypted for the current Windows user. The Backup-StudyGram.ps1 helper takes a new .p12 destination and interactively prompts for a separate password. Make and verify an independent encrypted backup before relying on the key. Copying only the Windows password file to another computer will not restore it. See [Play App Signing](https://developer.android.com/studio/publish/app-signing).
- The Firebase Android client file and signing material are omitted from the source. Download the current google-services.json from StudyGram Google Play in Firebase and place it at android/app/google-services.json before rebuilding. Check for both com.studdybuddyapp.studygram and com.studygram.app.preview. Earlier files lack the Play registration. The signing key is unrelated to this file.

## Live services

[Lovable Cloud](https://lovable.dev/projects/dbf08cab-e16f-4f05-bdd5-95fcc19c7c7b?view=more&subview=database) manages Supabase project plhzfgfrlxywxaccewyh. The website and Android apps point to that project. No backend migration is needed. The eight SQL migrations dated 20261228 were applied in the Lovable SQL editor. Do not replay them on this database. Check migration history before deploying through a CLI. The profile changes remove the interim signup and phone helpers and enable personal links. The inbox update adds account-specific settings, read status and direct chat acceptance. Its public functions use caller privileges. Only signed-in users can invoke them. Keep Lovable’s selected-security fixes in place.

Firebase project studygram-21ce2 has separate Play, legacy and preview Android clients. The studygram-android-push Worker uses an FCM-only service account and no Supabase admin key. Rotate the sender credential before 28 December 2027. Use android-push/deploy.ps1 with Wrangler on PATH for future sender updates. Only the explicit -Publish switch deploys. The root Cloudflare configuration targets the website. The public origin is https://studdybuddyapp.com. Mobile link summaries stay on device.

## Notifications and calls

Choose Settings → Notifications and enable alerts on each phone. The app asks for notification permission and registers only after opting in. The database queues a short-lived one-time delivery ID after an eligible event. The sender redeems it for eligible devices. Firebase receives device tokens and generic identifiers, without names, message text or file content. A tap opens the chat after membership checks. It never accepts a call or starts the microphone automatically. A foreground service supports ongoing joined audio sessions. Delivery is best effort. No automatic retry after a redeemed ticket fails. Inactive installations are skipped after 60 days without refresh.

The sender previously completed a zero-recipient round trip. On preview 1.5 one authorized direct message generated an Android alert on a second physical phone while the app was backgrounded. Tapping it opened the correct conversation and the decrypted message appeared. One voice invitation was accepted. Both phones indicated Connected with microphones on. Minimizing returned to the chat, and ending stopped both call services. No audio was recorded. That earlier direct call did not include a listening check. The channel listening results are listed above. Regression tests use synthetic users in isolated PGlite. The Android emulator tests use sample files and no personal accounts. After the in-place upgrade to 1.6, the TECNO CL9 and Samsung SM-S9180 each reopened the test chat and displayed the earlier decrypted message. Android reported 613 ms and 511 ms respectively to the first activity display. That timing excludes web content rendering and synchronization. No additional live messages or calls were sent.

## Release checks

The full npm and Bun dependency audits returned zero findings. Android release lint reported no issues. All 16 Android emulator checks passed, including notification playback state and private downloads. StudyGram opened to sign-in in airplane mode. The offline launch check does not measure signed-in inbox time or network performance. The simulated voice screen passed minimize, resume, mute and end checks. The Android build uses Gradle 8.14.9 with its distribution checksum pinned. The generated Cordova configuration is loaded by name at runtime. The app identifies it as a required resource.

The database metadata after activation showed one owner-only profile read policy and no phone column on the limited view. The referral insert policy was absent, all client insert privileges on rewards were removed and the award trigger was disabled. The old ContactsDialog was removed from the source. The local checks included 152 automated tests, TypeScript, a web build, a native build and a separate isolated delivery simulation. No real account data was used in the authorization tests.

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
