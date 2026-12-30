# StudyGram email

Use `studyGramMail` from `supabase/functions/_shared/studyGramMail.ts` for all emails created by StudyGram. It returns the subject, HTML, plain text and inline logo and book artwork together. Keep the artwork attached. Use `scripts/build-reset-art.mjs` to refresh it from the app assets.

```ts
const message = studyGramMail({
  subject: 'Welcome to StudyGram',
  headline: ['Welcome to', 'StudyGram'],
  preview: 'Your space for class conversations and study materials.',
  intro: 'Open your chats to get started.',
  action: 'open',
  detail: 'Save a class PDF to read when you are offline.',
  footer: ['Need help?', 'Open Help in Settings.'],
});
```

Pass plain text. Use one of the built-in destinations or omit the action. Authentication codes must never appear in a subject, preview or link. Always check the recipient separately. This example creates a message in memory and does not send it. Keep the reset mailbox dedicated to recovery. Do not send extra notifications as a side effect of adding a template. The fallback reset link and other provider-managed messages use the provider's templates.

## Recovery

The Android app opens the hosted recovery page. The two website hosts check for the private sender through a public availability endpoint. The gate lives only in the Worker secret and the protected sender configuration. Removing the Worker secret disables new code requests. Existing codes can still be entered through the recovery page. The link method can be opened directly with `/forgot-password?method=link`.

Apply `worker/mail-quota.sql` only to the dedicated Cloudflare D1 counter. Each accepted request reserves a slot before sending. No delayed emails are queued. The rolling limits are 12 attempts per minute, 50 per hour and 300 per day across the mailbox. One recipient can request once per minute, three times per hour and six times per day. Local network limits also apply. These are ceilings on attempts. Delivery can be lower because of provider limits, unavailable addresses and network failures.

The counter stores a timestamp and a keyed recipient tag. Old entries are removed on the next request after 24 hours. Do not log addresses, passwords, codes or tokens. The endpoint returns the same acceptance response regardless of registration or delivery status. Use the fallback if delivery fails.

Run `node --test tests/mail-quota.test.mjs tests/reset-template.test.mjs tests/link-preview-browser.test.mjs` with Node 22.16 or newer for the isolated simulation. No real emails are sent. Keep testing and actual mail delivery separate.
