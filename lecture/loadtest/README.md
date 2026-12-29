# StudyGram lecture capacity

## Listener queue and recovery

The pilot still allows 12 people including the host. Regular calls remain the default. The Worker now allows up to 12 new negotiations at once and prioritizes validated answers within the existing total of 24 concurrent exchanges. This leaves room to complete connections during a burst. The two queues share one limit of 320 waiting operations. A 410 response only counts as successful cleanup when closing a track that is already gone.

Both local harnesses cover 25, 100, 150 and 300 students plus the host. In `clients.mjs`, `answerP95Ms` and `answerWorstMs` measure successful answer requests during initial joins. The join times include any simulated loss and recovery. Set `RECOVERY=1` to drop every tenth initial answer reply and disconnect every fourth listener after two guests join. These scenarios exercise signaling and authorization with synthetic services. They do not measure time to first audio or change live capacity.

## 1.9.8 reliability checks

All 18 local scenarios for joining, delayed signaling, recovery and the SQLite Worker runtime passed. The live pilot still has **12 total seats**, a 15-minute time limit and a separate opt-in entry point. Regular calls are still the default. [Machine-readable results](reliability.json)

| Students plus a teacher | Shared IP join p95 | Separate IPs p95 | Slower shared IP p95 | Lost answer replies per test | Interrupted listeners per test | Last repair, shared / separate |
|---:|---:|---:|---:|---:|---:|---:|
| 25 | 137 ms | 121 ms | 501 ms | 2 | 6 | 1.56 / 1.68 s |
| 100 | 428 ms | 343 ms | 1,567 ms | 10 | 25 | 1.40 / 1.56 s |
| 300 | 1,093 ms | 930 ms | 4,653 ms | 30 | 75 | 1.62 / 1.63 s |

Run the reproduction steps below with RECOVERY=1 and the default simulated media delay of 12 ms. This run first discards a successful answer response for every tenth student. After the teacher invites two students to speak, every fourth student loses the teacher's receiving connection. Other incoming audio stays available. The test checks that the replacement is in the original seat, does not open a microphone and leaves no extra active subscriptions. The repair column measures time from simultaneous connection failures until the final replacement finished signaling. The groups can overlap. Each run also exercises a controller restart, permission changes and cleanup. The recovery run uses six quiet sync rounds so the single-window campus limiter still applies across all retries. No limits were increased on the live system.

The separate loopback WebRTC run sent 6,150,000 synthetic Opus packets across six cases, one and three speakers at each class size. All expected packets arrived. Each 300-student case ran for 90 seconds, with 30 seconds for the smaller cases. The largest gap was 143.514 ms. Local packet counts cannot establish speech quality, first audible sound, mobile switching performance, Cloudflare capacity or production costs. Use a separate remote rehearsal with consenting testers and a measured budget before raising the seat limit.

## 1.9.0 update checks

The new wait-for-change test used the actual TypeScript client and Worker with synthetic sign-in and media services. Set WATCH=1 to run this test in clients.mjs and runtime.cjs. All six app scenarios passed. The shared-address run with 300 students plus the teacher made 602 simulated backend checks over a quiet 20.099-second wait. A question change then woke the clients and forced them to reauthorize. The earlier six-second schedule with three requests per participant projected 3,010 checks over 20 seconds on average. The reduction for this quiet period is about 80%. Activity, latency and background timers change actual usage.

The local workerd and SQLite run also woke listeners at 25, 100 and 300 students. One additional connection was reserved for the teacher so the local load driver could issue a classroom action while all students were waiting. See [update measurements](update-checks.json). The audio measurements below remain the previous release’s separate transport test.

## 1.8.2 baseline

All runs used synthetic participants on one PC. The teacher is additional. The three-speaker case includes two of the students on stage. No real accounts, remote media service, notifications or microphones were used for the load tests. The app still defaults to regular WebRTC calls with Metered TURN available. The opt-in live lecture pilot stays at 12 total seats and 15 minutes.

### Results

| Students | Joined on one IP | Joined on separate IPs | Shared p95 | Separate p95 | Shared p95 under delay | One speaker, packets | Three speakers, packets |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 25 | 25 | 25 | 129 ms | 113 ms | 486 ms | 37,500 | 112,500 |
| 100 | 100 | 100 | 317 ms | 278 ms | 1,584 ms | 150,000 | 450,000 |
| 300 | 300 | 300 | 944 ms | 936 ms | 4,465 ms | 450,000 | 1,350,000 |

See [measurements](results.json). Each timing is the 95th percentile among participants in that run. These tests run independently.

1. **App simulation** runs the TypeScript lecture client and Worker together. A local subclass increases the seat count. The session starts with the teacher, then students check status, join and subscribe concurrently. The join clock stops at the simulated teacher subscription. Fake HTTP responses model successful authentication, membership and directory calls. Storage, WebRTC, Android and the SFU are substitutes. Each mock media request takes 12 ms, or 100 ms for the delay case. The test also checks overflow refusal, guest consent, 25 questions, controller restart, ten unchanged update rounds, guest removal, host departure and clean-up. At 300 students, all 900 receiving paths negotiated and all 903 media tracks closed. Timers and alarms advance manually. The limiter counts every request in a single window, even during an extended run.
2. **Local Worker runtime** uses SQLite-backed Durable Objects, mock media calls with 8 ms delay and internal synthetic actors. It tests joins, teacher subscriptions, two sync rounds and ending. A first local run on an older compatibility date refused a TCP connection during the largest burst. Workerd 2026-12-07 using the deployed compatibility date handled all sizes with connection pools of 64 and 300. The 300-student run with the larger pool took 2.652 seconds from join requests through all answers. This excludes remote authorization.
3. **Audio transport** uses Pion WebRTC over loopback, with a relay and a separate receiving connection for each remote speaker. Each sender publishes 32 kbps synthetic Opus frames every 20 ms for 30 seconds after setup. Receivers check sequence numbers and payloads. All 2,550,000 expected unique packets arrived with zero invalid packets or write errors. The longest gap was 71.249 ms. HeardAll counts students receiving a packet from every expected speaker. It does not measure decoded audio quality, microphone performance or speech intelligibility.

## Comparing the fixes

A separate matching Worker-only benchmark compares 9b23b5f and the update. Both use a test-only 301-seat limit, 12 ms simulated media delay, status → join → listen → answer, then one sync. The new client requests version 2 snapshots. On a single shared IP, the old limiter blocked completion for every student at both 100 and 300 in the simultaneous burst. The updated version admitted everyone. At 300 on separate IPs the p95 join time fell from 15,443 to 961 ms. Cumulative serialized storage writes fell from 140,374,380 to 661,261 characters and responses from 25,914,482 to 563,401. These are application-level measurements, excluding protocol costs.

The local tests do not establish internet performance, production capacity, billing, reliability across mobile handoffs or long sessions. Before the 1.9.0 optimization, 301 participants generated a projected 9,030 backend requests per minute under steady six-second polling. Use an isolated remote pilot and measure first sound, dropouts, permission changes and cost with representative networks.

## Reproduction

Use Node 22 with the app dependencies installed. From the repo root run:

    node --test tests/lecture*.test.mjs
    node lecture/loadtest/clients.mjs

For the slower run set SHARED_ONLY=1 and SFU_DELAY_MS=100 before running clients.mjs. The optional runtime.cjs harness uses miniflare 4.20260730.0, MINIFLARE_WORKERD_PATH pointing at a compatible workerd binary, and LOOPBACK_POOL set to 64 or 300. Run it from the repo root. All service credentials are synthetic.

For the media run use Go 1.27.5 and opusscript 0.1.1 installed in an external directory on NODE_PATH. From lecture/loadtest/media run the following with the output files in a temporary directory. Use UTF-8 without a BOM for the frames. Repeat with students 25, 100 and 300 and speakers 1 and 3.

    node signal.cjs > /path/to/temp/frames.json
    go mod verify
    go run . -frames /path/to/temp/frames.json -students 300 -speakers 3 -seconds 30

The large runs create hundreds of local peer connections. Allow enough memory and local UDP ports. No test flag changes the live seat limit.

## Isolated remote media check, December 29, 2026

One Windows host used Pion to publish synthetic Opus and create up to 300 independent receive-only WebRTC connections in a temporary Cloudflare SFU app. No StudyGram accounts, production rooms, microphones, recordings or chat messages were involved. Only the media transport was remote. The harness measured unique received packets over 12 seconds at 50 packets per second. It did not decode speech on phones or simulate a full class period.

| Method | Listeners with audio | Packets received of 180,000 |
| --- | ---: | ---: |
| Initial attempts | 280 | 168,000 |
| Immediate retries with a setup deadline | 220 | 132,000 |
| STUN and slower admission with one retry | 295 | 177,000 |
| STUN and separate retry rounds | 300 | 178,762 |

In the last run 14 concurrent joins were followed by up to three rounds of six concurrent repairs for failed joins only. 43 listeners missed their first attempt. Joining took 107.2 seconds with 60 retries. Each listener received 593 to 600 packets, median 596, with a maximum observed packet gap of 86 ms. Setup varied across runs. These results do not verify production readiness for 300 devices or a 300-seat live room. The live limit stays at 12, including the host.
