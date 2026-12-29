import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Deletion } from '@/components/chat/Safety';

export default function PrivacyPolicy({deletion=false}:{deletion?:boolean}) {
  const {user}=useAuth();
  return <div className="h-dvh overflow-y-auto bg-background text-foreground border-transparent" style={{borderTopWidth:"var(--safe-area-inset-top, env(safe-area-inset-top, 0px))",borderBottomWidth:"var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))"}}>
    <main className="mx-auto max-w-2xl space-y-5 px-6 pb-16 pt-5 leading-relaxed">
      <Link to={user?'/':'/auth'} className="text-primary">← Back to StudyGram</Link>
      <h1 className="text-2xl font-semibold">{deletion?'Delete your StudyGram account':'StudyGram privacy and community rules'}</h1>
      {!deletion && <>
        <h2 className="text-lg font-semibold">Your information</h2>
        <p>StudyGram uses your email for sign-in. Your name, username and photo are visible to people in shared conversations, connections and pending requests. Connected friends can also see your bio, interests, study details and activity. Sharing a profile link lets signed-in recipients see your name, username and photo and request a connection. Anyone can forward it. Replace or disable it in Share my profile. Phone discovery and referrals are off. You can clear a previously saved number in Edit profile. Avoid sharing sensitive information.</p>
        <p>Lovable Cloud and Supabase store account information, memberships, messages, uploaded files and reports. Private text messages are encrypted for registered devices. Signed-in devices register public keys automatically. Private keys stay on your device. A new device may need a backup to read older messages. Group posts, reports, metadata and uploads do not have the same protection. Anyone with a public file link may be able to read it.</p>
        <h2 className="text-lg font-semibold">Audio, files and alerts</h2>
        <p>StudyGram uses your microphone for voice features you start. Joined calls can continue in the background. Leave the call to stop. Audio may pass through relay servers. Ask everyone before recording. Recordings can be shared. Recent chats are cached in encrypted device storage for up to seven days. Signing out or turning off Keep recent chats offline in Settings → Storage and downloads clears these copies. Other devices may show older copies until they reconnect. Files are cached separately. Save offline keeps a device copy for your account. Remove copies under Downloaded. Clearing app data or uninstalling removes Android downloads. Opening third-party media or links may share your network address with the provider.</p>
        <p>For a link preview, StudyGram sends the public web address to a Cloudflare service that checks your sign-in and requests the page and its picture. The service can cache previews for a day. It does not send your StudyGram sign-in or the rest of your message to the website. Encrypted messages require a tap on Load link preview first. Other previews can be stored on this device for your account. Turn on Data saver to skip preview requests.</p>
        <p>Regular calls use WebRTC and may use a Metered relay. When you open Lecture pilot, a separate Cloudflare service verifies your account and group membership with StudyGram. If you join, Cloudflare forwards audio and temporarily handles your username, account and room identifiers, participation and class questions. These sessions are not end-to-end encrypted. Participants can read the last 25 questions. The lecture service clears the room and questions when the host ends the session or it expires. A daily count limits pilot usage. Listening alone does not require microphone access.</p>
        <p>If you enable Android alerts, Google Firebase and Cloudflare process device tokens and account, conversation and event identifiers. Alerts omit message text. Turn alerts off in Settings. Registration stops being used after 60 days without a refresh. A failed removal can leave an inactive registration on the server.</p>
        <p>Drafts, queued texts, reminders and PDF notes are encrypted on the device. Signing out removes pending items and drafts. PDF notes, folders and preferences stay on this device for the account until removed or app storage is cleared. An optional Android lock uses the phone’s own authentication. StudyGram does not receive your fingerprint or PIN.</p>
        <p>Scheduled messages send from this device when StudyGram is open and online at or after the selected time. You can cancel pending items in Planner and outbox. On Android you can allow automatic downloads on unmetered Wi-Fi or pause them with Data saver.</p>
        <h2 className="text-lg font-semibold">Community rules and child safety</h2>
        <p>Do not post harassment, threats, hate, spam, impersonation, sexual exploitation or nonconsensual material. StudyGram prohibits child sexual abuse and exploitation, grooming and child sexual abuse material. Violations may lead to content removal or account restrictions.</p>
        <p>Report a message or block direct contact from its menu. For urgent safety concerns contact local emergency services. Report suspected child exploitation directly to the safety contact below. Include account names and dates without sending abusive images or videos.</p>
      </>}
      <h2 className="text-lg font-semibold">Account and data deletion</h2>
      <p>Open Settings and choose Request account deletion, or email nursesrevision@gmail.com from the registered address with the subject “Delete my StudyGram account”. Do not include a password. Support may verify ownership before processing.</p>
      <p>The request covers your login, profile, messages, files, device registrations and associated data. Data remains until processed. Copies already saved by others may remain. Ask support about retention of safety reports or backups.</p>
      {user && <Deletion key={user.id} owner={user.id}/>}
      <p>For privacy, safety or deletion requests, contact <a className="text-primary break-all" href="mailto:nursesrevision@gmail.com">nursesrevision@gmail.com</a>.</p>
      <Link className="block text-primary" to={deletion?'/privacy':'/delete-account'}>{deletion?'Privacy and community rules':'Account deletion options'}</Link>
    </main>
  </div>;
}
