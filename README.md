# osu! bingo

Live two-player lockout bingo for osu!. Create a room, send the invite link, and race your opponent to complete challenges. The board syncs instantly, and every claim plays an effect and a sound on both screens.

## Features

- **Rooms with invite links.** No accounts. One player creates a room, the other opens `/r/CODE`. Extra people can watch as spectators.
- **Rank-tuned challenges.** 164 challenges whose star ratings, pp, combo and leaderboard targets scale from both players' global ranks. Fine-tune from −0.5★ to +1★.
- **Three win conditions.** First full line, first to 13 squares, or most squares. Optional time limit (30 min to 3 h).
- **Proof links.** Paste an osu! score link when you claim. It appears in the match log and on the square.
- **Match log and chat.** Claims, unclaims, swaps and the result are logged; links in chat are clickable.
- **Effects and sound.** Approach circle, particle burst, "300" judgement, win confetti. Sounds are synthesized in the browser (no audio files). Volume and effects can be changed in settings.
- **Swap squares** before you start if you both dislike a challenge.
- **Reconnects automatically.** Your seat is tied to your browser, so refreshing or reopening the link puts you back in your seat.

## Run it locally

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. To test two players on one computer, use a normal window and a private window.

For your friend to join over the internet, deploy it (below). Running locally only works for people on your network, unless you port-forward port 3000.

## Deploy for free on Render

1. Put this folder in a GitHub repository.
2. Go to https://render.com, sign in with GitHub, and choose **New → Blueprint**.
3. Pick the repository. Render reads `render.yaml` and sets everything up.
4. When it's live, open the `https://….onrender.com` address and create a room.

Things to know about Render's free plan:
- The server sleeps after about 15 minutes with nobody connected. The first visit after that takes 30–60 seconds to wake it up.
- Rooms are kept in `data/rooms.json` on the server's disk, which is wiped when Render restarts or redeploys the app. An active game survives; a room from last week may not.

Other hosts that run Node with WebSockets work too (Railway, Fly.io, a VPS). Set the start command to `npm start`; the server reads the port from the `PORT` environment variable.

## Project layout

```
server.js          Express + Socket.IO server: rooms, seats, claims, win checks, time limits, chat
shared/pool.js     Challenge pool, rank tuning and board generator (used by server and browser)
public/index.html  Home page and room page
public/app.js      Client: rendering, claiming, popovers, chat, modals
public/fx.js       Synthesized sounds and particle effects
public/style.css   Styles
public/bg.jpg      Background artwork
```

## Editing challenges

Challenges live in `shared/pool.js` as `[tier, category, text]`. Tier is 1 (easy), 2 (medium) or 3 (hard). A board takes at most three challenges from one category.

Tokens in the text are filled in from the players' ranks:

| Token | Becomes | Example at rank ~#38k |
|---|---|---|
| `{s+0.5}` | Star rating: baseline for the rank, plus the offset | `6.1` |
| `{p0.9}` | pp: share of a typical top play at that rank | `300` |
| `{c190}` | Combo: baseline star rating × number | `1,100` |
| `{r0.015}` | Rank climb: share of the rank | `550` |
| `{l35}` | Leaderboard position: rank ÷ number | `1,100` |
| `{g0.03}` | pp gain: share of a typical top play | `10` |

The rank-to-star-rating curve is the `RT` table, and the rank-to-top-play curve is `PT`. Raise the numbers there if boards feel too easy across the board.

## Note on the artwork

`public/bg.jpg` is the background image you provided. If you make the site public, check that you're allowed to use it, and credit the artist.
