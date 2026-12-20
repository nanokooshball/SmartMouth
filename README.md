# SMART MOUTH — The Sassy Trivia Show

A party trivia game for your TV. Up to 4 players buzz in on their phones while
**Roxie**, a host with an attitude problem, reads the questions and roasts wrong answers.

## What's in the folder

| File | What it is |
|---|---|
| `index.html` | The game show. Open it on a computer and cast it to the TV. |
| `buzzer.html` | The phone buzzer. Players reach it by scanning the QR code on the TV. |
| `questions.js` | **The question bank (1,000 questions). Add your own here.** |
| `game-net.js` | Connection code that links the phones to the TV. You don't need to touch it. |
| `tts-worker.js` | Roxie's TV voice engine. You don't need to touch it. |

---

## 1. Put the folder online (one-time setup)

The phones need a web address to load the buzzer page, so the folder has to be
served from a web address. It won't work if you just double-click the file. Pick one:

**Option A: a free static web host (easiest, works from anywhere)**
Upload the whole folder to any free static hosting service, such as GitHub Pages,
Netlify, or Cloudflare Pages. You'll get a link like `https://yourname.github.io/smart-mouth/`.
Open that link on the computer you'll cast from.

**Option B: run it from your own computer on home Wi-Fi**
1. Open a terminal in this folder and run: `python3 -m http.server 8000`
   (on Windows: `py -m http.server 8000`)
2. Find your computer's local IP address (Windows: run `ipconfig`; Mac: System Settings → Wi-Fi → Details).
   It looks like `192.168.1.23`.
3. On that computer, open **`http://192.168.1.23:8000`** (use your own number, **not** `localhost`,
   because phones can't open "localhost").
4. The phones must be on the same Wi-Fi.

> Both options need an internet connection. The TV and phones pass messages through free public
> message relays (like a chat app), so phones can be on Wi-Fi or cellular data. Only player names,
> answers and scores go through them.

## 2. Cast it to the TV

1. Open the game page in **Google Chrome** on your laptop.
2. Chrome menu **⋮ → Cast, save and share → Cast…** → choose your TV.
   Under **Sources**, pick **Cast tab**.
3. Click **▶ Start the show**, then press **F** for full screen.
4. Keep the game tab in front while you play. Browsers slow down background tabs, and that makes the music stutter.

**About Roxie's voice:** Roxie's voice is generated inside the page by a free neural voice, so it
comes through the TV along with the music. The voice downloads once (about 60 MB) the first time
you open the game on a computer, then it's saved in the browser. The lobby shows the download
progress; until it finishes, Roxie temporarily uses the laptop's built-in voice. Use **▶ Test voice**
in the lobby to check it. The *Host voice* menu has five TV voices (American and British); the
"Laptop speakers only" voices there won't play on the TV.

## 3. Join on phones

Each player scans the QR code on the TV (or types the link and the 4-letter room code),
enters a name, and taps **JOIN**. Up to 4 players. If a phone disconnects or the page is
refreshed, it rejoins automatically with the same name and score.

**Try it without phones:** in the lobby, click **Same-computer test mode**. Then open the buzzer
link in extra browser tabs, and each tab acts as one player.

---

## How to play

- **The board:** 6 categories × 5 squares. History, Geography, Science and Politics appear on every
  board. The other two columns rotate through Sports, English Lit and Pop Culture.
  The player in control picks a square on their phone (or click it on the laptop).
- **Buzzing:** Roxie reads each question aloud. Buzzers stay locked for the first **5 seconds** so
  everyone can read it (phones show a WAIT countdown), then anyone can buzz in. Right answer: you win the money and take control.
  Wrong answer: you lose that much, and everyone else gets a rebound with your answer crossed out.
- **🔩 The Screw:** once per game, instead of buzzing, you can *screw* a rival. They're forced to
  answer immediately. If they're wrong, they lose the money. If they're right, **you** pay.
- **💣 Sass Bombs:** hidden squares (1 in round 1, 2 in round 2). Only the player who picks it can
  answer, after making a wager.
- **Round 2 "Double Trouble":** values are doubled. The player in last place picks first.
- **The Last Word:** one final question. Everyone secretly wagers up to their score, then answers
  on their phone. Highest score wins.

**Music:** six background styles (funk, disco, synthwave, lo-fi, swing jazz, 8-bit). By default the
game shuffles to a different one every round. Pick a favorite in the lobby's *Music* menu.

Game length is set in the lobby: **Quick** (1 round + final, about 20 min) or **Full** (2 rounds + final, about 40 min).

**TV controls:** `F` full screen · `M` music on/off · `V` voice on/off · `S` or `Space` skip the
host's line. Move the mouse to show the toolbar (it includes ⏏ to end a game).

---

## Adding your own questions

Open `questions.js` in any text editor. Each question is one line:

```js
["Category", difficulty, "Question?", "Correct answer", "Wrong 1", "Wrong 2", "Wrong 3"],
```

- **Put the correct answer first.** The game shuffles the choices.
- **difficulty** is 1 (easy, $100 square) through 5 (hard, $500 square).
- **Category** can be anything. A brand-new category name (say `"Movies"`) automatically joins the
  rotating columns. To make a category appear on *every* board, add it to
  `TRIVIA_CORE_CATEGORIES` at the top of the file.
- Keep the comma at the end of each line. If a question needs a double quote inside it, write `\"`
  or use 'single quotes' instead.
- For a full category column you need at least one question at each difficulty 1 to 5. About 10+ per
  category is better, so games don't repeat.
- Save, then reload the TV page. The title screen shows how many questions loaded and warns you
  if any line is broken.

**No repeats:** the game remembers which questions it has asked on that computer and avoids them
until a category runs out. You can reset this in the lobby (**Forget asked questions**).

## Tweaking

The timers (the 5-second read lock, and how long to buzz, answer and wager) are near the top of `index.html` under
`tweakable settings`. Values are in milliseconds.

## Troubleshooting

- **"No questions loaded"**: `questions.js` has a typo (usually a missing comma or quote), or it isn't in the same folder.
- **Phones can't open the link**: see step 1. The page must be served from a web address, and on home Wi-Fi it must use your computer's IP address, not `localhost`. You can also type the correct address into the lobby's *Phone link* box.
- **Phone stuck on "Joining room"**: the phone screen now says what step it's on. "No answer from room…" means the TV page isn't open on the lobby or the code doesn't match. Phones try each relay in turn, so give it up to 20 seconds. If you reload the TV page, phones reconnect on their own.
- **Red "Connection problem" in the lobby**: the laptop can't reach any relay. Check its internet connection; some school/work networks block them, so try another network.
- **Roxie's voice only on the laptop**: in the lobby, make sure *Host voice* is one of the "Plays on the TV" voices and the status says "TV voice ready". If it says the TV voice couldn't load, the browser couldn't download it (try Chrome or Edge, and check the internet connection).
- **No sound**: click the page once (browsers need a click before playing audio) and check the 🎵 / 🗣️ toolbar buttons.
