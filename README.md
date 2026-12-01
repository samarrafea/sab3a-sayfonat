# سبع سيفونات — Sab'a Sayfonat

A browser-based multiplayer version of the Iraqi street game from the 1990s:
seven stacked soda caps, a green tennis ball, white chalk, and a neighbourhood street (الدربونة).
Play locally on one device, or online with friends (private room codes) or strangers (public rooms and matchmaking).
It includes team text chat, team voice chat, a reporting system, and an admin moderation dashboard.

All graphics (houses, doors, shanasheel, water coolers, chalk, kids, caps, ball) are drawn in code on an HTML5 canvas.
All sounds are generated live with the Web Audio API. No images, music or sound files are used, so there is nothing copyrighted.

---

## 1. Requirements

* **Node.js 22.13 or newer** (uses the built-in `node:sqlite`, so there is no native build step). Check with `node -v`.
* A modern browser (Chrome, Edge, Firefox or Safari). It works on desktop and on mobile with touch controls.

## 2. Install and run

```bash
npm install
npm run build      # builds the React client into client/dist
npm start          # starts the game server
```

Then open **http://localhost:3000**.

The database (`data/sab3a.db`) is created and seeded automatically on first start.
You can also create it explicitly with `npm run db:init`.

### Development mode (hot reload)

```bash
npm run dev
```

* Client: http://localhost:5173 (Vite; it proxies `/api` and `/socket.io` to the server)
* Server: http://localhost:3000

### Tests

```bash
npm test
```

There are 12 tests:

* **Engine** (`tests/engine.test.ts`): 36 bots-only matches across all difficulties, the throw/miss/turn rules, the hit → prison rule, catch/intercept, the hidden-ball trick (including the check that the server hides the holder from the other team), the secret hand-off, and cap placement → win.
* **Moderation** (`tests/moderation.test.ts`): Arabic and English filtering, evasion tricks, threats, personal info, flood and duplicate detection.
* **Online end-to-end** (`tests/online.test.ts`): starts a real server with a temporary database. Scripted clients register, create and join a room, chat, and play a full server-authoritative match over Socket.IO. Then it checks match persistence, a report with message evidence, and the admin warn, suspend, unban and dismiss actions. A second test covers matchmaking with bot fill.

## 3. Accounts

| Account | Password | Notes |
|---|---|---|
| `admin` | `admin1234` | Administrator. Opens the moderation dashboard at `/admin` |
| `ahmed`, `zainab`, `ali`, `noor` | `test1234` | Test players |
| **Guest** | — | The "العب كضيف" button. You can turn a guest into a full account later from the profile page |

To test online play on one computer, open a second browser profile or a private window and log in as a different test account.
Local mode (`/local`) needs no account.

## 4. How to play

1. **Throwing (الرمي):** teams take turns rolling the green ball from behind the chalk throw line at the stack of 7 caps.
   * Hold to charge. The power meter swings back and forth.
   * A harder roll goes faster but is less accurate.
   * The throw distance depends on the difficulty: Easy 250, Medium 420, Hard 600 units.
2. The first team to knock the stack down becomes **the rebuilders (البنّاؤون)**. The other team becomes **the defenders (المدافعون)**.
3. **Chase (المطاردة):**
   * Rebuilders pick up the scattered caps one at a time and drop each one into an empty chalk square.
   * On **Hard**, cap *n* must go into square *n*.
   * Defenders fetch the ball, pass it to each other, and throw it at the rebuilders.
4. **Hits:**
   * A ball that hits a rebuilder while it is in the air puts that player in **the prison (السجن)**, a chalk box on the sidewalk. They stay visible there with the label "مُقصى".
   * A ball rolling on the ground is harmless. Rebuilders can kick it away.
5. **Catching (لگف):** a rebuilder who presses catch within 0.35 s of the ball arriving catches it and punts it far away.
6. **Hidden-ball trick (خبّي الكرة):** a defender with the ball and a teammate close by can hide it.
   * The opposing team sees a **؟** over every member of the huddle. The server does not send them who really holds the ball.
   * During the huddle the ball can be handed over secretly.
   * The trick lasts 6 s and ends as soon as someone throws or the huddle splits up. It then has a 14 s cooldown.
7. **Winning:**
   * The rebuilders win when all 7 caps are placed.
   * The defenders win when every rebuilder is in prison, or when the 4-minute chase timer runs out.

### Controls

| Action | Desktop | Local P1 | Local P2 | Mobile |
|---|---|---|---|---|
| Move | WASD / arrows | WASD | Arrows | Left joystick |
| Aim | Mouse | Auto | Mouse / auto | Auto, or tap the target |
| Throw (hold, then release) | Left click / Space | F | Enter / click | رمي button |
| Pass | E / right click | G | Right Shift | تمرير button |
| Hide the ball | Q | R | / | خبّي button |
| Catch (rebuilder) | Space / click | F | Enter | لگف button |
| Switch teammate (local) | Tab | Q | . | تبديل button |

## 5. Architecture

```
sab3a-sayfonat/
├── shared/src/          # game engine shared by server and client (TypeScript, no DOM)
│   ├── engine.ts        # authoritative simulation: phases, physics, collisions, rules, win checks, per-team snapshots
│   ├── bots.ts          # AI for bots, disconnected players and local teammates (uses the same intent API as humans)
│   ├── constants.ts     # layout of the street, chalk squares, prison, difficulty tuning
│   └── types.ts
├── server/src/
│   ├── index.ts         # Express + Socket.IO bootstrap, serves client/dist
│   ├── rooms.ts         # rooms, teams, ready/host, 30 Hz authoritative game loop, chat, matchmaking, WebRTC signalling relay
│   ├── api.ts           # REST: auth, profiles, leaderboard, match history, reports, admin
│   ├── moderation.ts    # layered text moderation (see §6)
│   ├── db.ts            # SQLite schema + seed (node:sqlite)
│   └── auth.ts          # scrypt password hashing, HMAC-signed tokens
├── client/src/
│   ├── game/            # canvas renderer, procedural neighbourhood art, sprites, Web Audio SFX, GameView (input + HUD)
│   ├── pages/           # the 16 screens
│   ├── components/      # chat, voice, report modal, avatar editor, results, difficulty picker
│   └── lib/             # session/socket, WebRTC voice
└── tests/
```

**Why this stack.** React, TypeScript and Vite are used for the UI, with plain HTML5 Canvas 2D for the game.
A full game engine was not needed, and drawing in code gives the hand-chalked, vintage look.
Node, Express and Socket.IO handle the real-time server.
SQLite through the built-in `node:sqlite` means there is nothing to install.
The same engine runs on the server for online play and in the browser for local play, so the rules exist in exactly one place.

**Server authority and anti-cheat.**

* Clients send only *intents*: a movement vector, an aim point, and throw/pass/hide/catch.
* The server simulates everything: positions with speed limits, ball flight, collisions, eliminations, cap placement, and win conditions. It rejects actions that are invalid, such as throwing without the ball, acting out of turn, or acting during a cooldown.
* Power and aim values are clamped, and input messages are rate-limited.
* Snapshots are filtered per team, so the hidden-ball holder is never sent to the opposing team's clients.
* Match results and stats are written only by the server.

**Connections.**

* If a player disconnects mid-match, a bot takes over their player until they rejoin. Re-opening the room URL restores control.
* If the host leaves, another human becomes host.
* Empty rooms are cleaned up.

## 6. Chat, voice and moderation

**Text chat.**

* There are two channels: team and room-wide. The host can turn off the room-wide channel.
* Arabic and English are both supported, with automatic text direction.
* There are quick-message buttons.
* Each message has a "mute this player" button (stored locally) and a "report" button.

**Automatic moderation.** Keyword matching is only one of the layers:

1. Normalisation that defeats evasion: diacritics, tatweel, Arabic letter variants, repeated letters, leetspeak, and spaced-out letters.
2. An Arabic and English lexicon with categories and severities: profanity, insult or bullying, harassment, threats, hate.
3. Detectors that do not depend on keywords:
   * **Phone numbers and e-mails are masked.** Many players are children.
   * Links are removed.
   * Shouting and character floods are detected.
4. Behaviour tracking:
   * A flood limit and a duplicate-message limit.
   * Repeated violations lead to an automatic 10-minute chat mute and an **automatic report** for human review.
   * Three or more different reporters within 24 hours lead to a temporary chat mute until an admin reviews the case.
5. Human review in the admin dashboard decides every real sanction.

There is a hook for an external ML classifier (`externalClassifier` in `moderation.ts`), for example Google Perspective API. **It is not connected.** Connecting it needs an API key and sends chat text to a third party, which you would have to disclose in a privacy notice.

**Reports.**

* Each report stores:
  * the reporter
  * the reported player
  * the reason (offensive language, bullying, harassment, threats, inappropriate messages, inappropriate voice, cheating, other)
  * the room code and match ID
  * the time
  * a **copy of the selected chat messages as evidence**
* Duplicate reports are blocked, and reports are rate-limited.

**Admin dashboard (`/admin`).**

* Shows statistics, report queues (open, actioned, dismissed), evidence, the surrounding room chat, and the reported player's sanction history.
* Actions:
  * **warn**, delivered live and on next login
  * **suspend** for 1 hour to 1 month
  * **ban**
  * **dismiss**
  * chat-mute
  * unban
* Also includes a user search and a log of auto-flagged messages.

**Voice chat.**

* Team-only WebRTC peer-to-peer mesh (at most 4 people), with signalling relayed over Socket.IO.
* Controls: mute or unmute your microphone, a speaking-level meter, mute any teammate, and report inappropriate voice.
* **Voice is not recorded and not moderated automatically.** Audio never passes through the server. That protects privacy, but it means a voice report relies on the reporter's description and the number of reports.
* Automatic voice moderation would need an external speech-to-text and classification service, a media server (SFU) to access the audio, and explicit consent and disclosure for recording. None of this is included.
* The default ICE setup uses Google's public STUN server. Players behind strict or symmetric NATs need a **TURN server**, which is an external service. Configure it with `VITE_ICE_SERVERS`.
* The microphone needs a secure context: `https://` or `localhost`.

**Privacy.**

* No e-mail address, phone number or real name is collected. Accounts have only a username and a password, stored as an scrypt hash.
* Chat messages are deleted after `CHAT_RETENTION_DAYS` (default 30). Report evidence is copied into the report.
* Players can delete their own account from their profile.

## 7. Deploying online

The app is a single Node process that serves the API, the WebSockets and the built client. It needs a host that keeps a long-running process and allows WebSockets, such as Render, Railway, Fly.io, or a VPS.

1. `npm ci && npm run build`
2. Set the environment variables, at least `AUTH_SECRET` (a long random string) and `ADMIN_PASSWORD`. Set `SEED_TEST_ACCOUNTS=false`.
3. Start the server with `npm start`. It listens on `PORT`.
4. Put `DB_FILE` on a **persistent disk or volume**. SQLite lives in a file. For multiple instances, move to PostgreSQL. The SQL is standard, and only `db.ts` would change.
5. Serve over **HTTPS**, which the microphone requires. Most platforms do this automatically. On a VPS, put Caddy or nginx in front with WebSocket upgrade enabled.
6. For reliable voice across networks, add a TURN server (coturn or a managed one) and rebuild with `VITE_ICE_SERVERS`.
7. **Scaling past one server:** rooms live in memory on one process. Use sticky sessions with the Socket.IO Redis adapter, or route by room code.

Example with Docker:

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY . .
RUN npm ci && npm run build
ENV PORT=3000 DB_FILE=/data/sab3a.db
VOLUME /data
CMD ["npm", "start"]
```

## 8. Known limitations

* Voice is peer-to-peer and limited to teams of up to 4. There is no TURN server or voice moderation by default (see §6).
* The keyword lexicon is intentionally small. Extend it for production, and consider connecting a classifier.
* Online play uses snapshot smoothing without client-side prediction. It feels best below about 150 ms latency.
