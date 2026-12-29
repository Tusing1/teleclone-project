# Link previews and in-app browsing

## Changes

- Known StudyGram application routes use React Router, not an iframe or a new tab. A shared homepage link leaves the current conversation and audio intact with a short confirmation toast. Unknown paths/downloads are not falsely treated as application routes.
- StudyGram links use a bundled logo. External cards show the original host. A standalone address becomes the card. Only the first two distinct eligible links receive cards. Group and channel Meet links keep a separate Join action.
- In encrypted messages the reader must request a preview explicitly. Data saver suppresses network lookups. Public HTTPS is required, with filters for common invitation, recovery, meeting and credential links. Filters cannot identify every private URL. Do not share secrets in links.
- An authenticated service fetches page metadata and the picture, validates redirects and limits both responses to 512 KiB each. It sends a raster image inline, with a site icon or letter as fallback. The device does not load a tracking image from a shared site. A preview is not proof of trust.
- The service caches previews for up to one day. The device compresses the picture and stores up to 100 ordinary cards per account, with a combined picture budget of three million encoded characters. Cached cards can be read offline and persist on the device. Encrypted message previews bypass the persistent client cache. The original link, including its fragment, stays the navigation target.
- The API accepts signed-in users verified against the existing Supabase Auth service and rate-limits requests per user. Only public HTTPS links on the default port are accepted. Credential-bearing URLs, local names, IP literals, private/reserved DNS answers, unsafe redirects, oversized bodies and non-HTML pages are refused. No client authorization or cookies are forwarded to destination sites; URLs are submitted in a POST body and edge-cache keys are hashed.
- Destination/asset DNS records are checked before requests. Validation fails closed for ambiguous address ranges. This runs on Cloudflare's public fetch network, not inside a private network; do not move this fetch service to an intranet-capable host without DNS-pinned transport and a new SSRF review.
- External sites may block previews. The web viewer still offers a browser fallback. Native clients use the Capacitor Browser integration.

## Deployment

Cloudflare serves the web endpoint at /api/link-preview on the two existing site hostnames. The native app uses the fixed studygram-link-previews.juliustusing1.workers.dev endpoint and refuses redirects. Deploy that separate service with the configuration at worker/wrangler.previews.jsonc when changing the shared Worker implementation. It has no site assets. No schema change is needed.

## Verification

Run `node --test tests/*.test.mjs`, application and worker TypeScript checks, production/PWA build, and `npx wrangler deploy --dry-run` before publication. Verify the production bundle and preview API signed-out rejection after publication. Live authenticated preview verification requires a consenting signed-in user and an existing public link or an approved self-chat test message.
