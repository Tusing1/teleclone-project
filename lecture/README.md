# StudyGram lecture pilot

Regular calls stay on the existing WebRTC path with Metered TURN available. Only the group or channel menu opens Lecture pilot. There is no automatic switch. Choose Start pilot with mic on to begin. A lecture does not create a regular call or send a group notification. Use the same group menu to join.

## Operations

The Worker uses a single SQLite-backed Durable Object. Its four encrypted bindings are HOST_ID (the approved teacher’s StudyGram UUID), PUBLIC_KEY (the existing public client key), SFU_ID and SFU_SECRET (the dedicated Cloudflare application). Use Cloudflare’s Worker settings or Wrangler secret put. Never commit their values. Keep logging disabled. Deploy the Worker independently with Wrangler using lecture/wrangler.toml. The app targets the existing studygram-lectures workers.dev endpoint.

The Worker validates the signed-in user with Supabase and checks current membership on each request. The teacher needs admin or owner rights. The client receives seat identifiers and WebRTC descriptions. It never receives service credentials or chooses an SFU session ID. A guest invitation allows a publication only after the guest opts in. A listener opens one receiving connection per publishing participant, without microphone capture. A broadcaster sends one audio track to Cloudflare. Revoking a guest closes the publication and associated receiving tracks. A removed participant has no further access to the control API. Media cleanup for a disconnected client is asynchronous.

The pilot allows one room at a time, four starts per UTC day, 12 seats including the teacher, two invited guests and 15 minutes per room. An abandoned seat expires after 90 seconds plus the alarm interval. The host leaving ends the lecture. The service retains the last 25 questions during the session and deletes the room at the end. Failed close operations are retried. The pilot has no recorder. Cloudflare forwards audio and participants can see usernames. Use fictional sample material during trials.

## Verification and expansion

Run node --test tests/lecture*.test.mjs. These local simulations do not contact Cloudflare or real student records. A separate empty transport handshake checked service credentials. Two short Android pilot sessions verified teacher audio, listener-only playback with a PDF, Android Home, guest invitation and revocation, and ending from the reader. The listener confirmed clear audio. Only the teacher used a microphone. These checks did not measure classroom capacity.

Before increasing capacity, test with consenting participants on different networks. Include mic denial, invitation refusal, revocation, ending from the host, suspended devices, reader controls, changing networks, private connectivity restrictions and abrupt disconnects. Check actual audio quality, time to first sound, battery use and billing metrics. This pilot uses STUN and may fail on restrictive networks. Evaluate TURN separately if those tests require it.

[Local simulations](loadtest/README.md) covered 25, 100 and 300 students with one or three speakers. The limit override lives only in the local harness. The Worker bounds remote setup at 24 concurrent exchanges, verifies the same seat, invitation and publication at commit, and saves each participant separately. Older clients receive the full participant list. Current clients can skip unchanged responses. The Worker prioritizes closing publishers, then drains smaller batches using alarms. The room can migrate the earlier storage format on first load. End active pilots and allow clean-up before reverting to an older Worker that expects a single record.

In 1.9.0 the Worker checks the user and reads membership with its related room in one query. These checks run for every request, including synchronization. Idle clients can wait up to 20 seconds for an update. A change during this wait only sends a refresh hint. The client obtains a freshly authorized snapshot, including when the host ends the room. A pending wait does not block questions, invitations or ending. The existing six-second client timer skips ticks while waiting. It still stops expired lectures. Older clients continue using ordinary sync.

Quiet-room checks fell in local testing. Busy rooms, suspended clients, remote network performance and actual cloud usage still need measurement before increasing the live seat count.

## Billing and recovery

Cloudflare Realtime is a subscription with usage charges above the included allowance. These app limits are not a billing cap. Monitor account usage before and after a trial. Stop an active lecture with End lecture and wait for shutdown before disabling new starts. Remove HOST_ID from the Worker to deny subsequent requests, including joining and renewal. If credentials are exposed, revoke the dedicated SFU application and replace its secrets. Rolling back the site does not cancel a Cloudflare subscription. Regular calls do not depend on this Worker.
