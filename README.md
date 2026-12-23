# Meta Rewind

**Revisit every connection, conversation, and memory.**

Meta Rewind turns your downloaded Facebook, Messenger and Instagram data into screens that look and feel like the apps, so you can scroll back through old chats, posts, photos and stories as if you were there again.

Everything runs on your own computer. Nothing is uploaded anywhere.

## What you get

- **Messenger**: every chat, with bubbles, photos, videos, voice messages, stickers, reactions, calls and shared links. Your Facebook chat history and your separately downloaded **end-to-end encrypted chats are merged into one conversation per person**. You can search inside a chat, jump to any date, and browse a chat's shared media. The download button at the top saves the whole chat as one HTML, JSON or text file.
- **Facebook**: a feed of your posts, your profile (intro, about, friends, photos and albums), friends since dates, sent, received and removed requests, and who you follow.
- **Instagram**: your profile grid, post viewer with carousels, a story player, Direct messages, followers, following and who doesn't follow you back.
- **Your information / Your activity**: every other page in your download (likes, comments, searches, logins, ads, settings and more), readable and filterable.
- **On this day**: posts, photos, stories, new friends and chats from the same date in past years.
- **Search everything**: one search box across all your Messenger and Instagram messages.

## 1. Download your data from Meta

In the Accounts Center go to **Your information and permissions → Download your information**.

- **Facebook** and **Instagram**: request a download to your device. HTML and JSON both work. Choose **All time** to get everything, or a shorter date range.
- **Messenger encrypted chats**: newer Messenger chats are end-to-end encrypted and are **not** in the Facebook download. Download them separately from Messenger's settings, under the end-to-end encrypted chats / message storage section (the menu names change from time to time).

Unzip each download.

## 2. Put the folders in `data/`

```
meta-rewind/
└── data/
    ├── facebook-yourname-…/     ← Facebook download
    ├── messenger-yourname-…/    ← encrypted Messenger chats
    └── instagram-yourname-…/    ← Instagram download
```

The app decides what each folder is from its name: it must contain `facebook`, `messenger` or `instagram`. You can keep Meta's own folder names. If a download comes in several parts, put each part in its own folder (for example `facebook-part1`, `facebook-part2`).

Everything in `data/` is ignored by git, so your data never gets committed.

## 3. Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173.

To run the faster, built version instead:

```bash
npm run build
npm start
```

The app only listens on this computer (127.0.0.1), so other devices on your network cannot open it.

If you add or replace folders in `data/`, restart the app.

## How it works

- The app is built with [Next.js](https://nextjs.org). `app/` holds the routes: `app/api/` answers the web app's questions, `app/media/` and `app/thumb/` send photos and videos (and small previews of them) from your export folders.
- `server/` does the work behind those routes. On first use it scans `data/`, reads every chat, and merges Facebook chats with the encrypted Messenger chats (matched by the people in them, then by name; duplicates are dropped). Other pages are read when you open them. Photos and videos are served straight from your export folders.
- `server/parse/` holds the readers: one general reader for Meta's HTML pages, one for Meta's JSON files, and readers for HTML chats, JSON chats and encrypted chat exports.
- Meta's HTML pages print times without a time zone. The app works out each export's zone from the page header, so messages from all three downloads line up in the right order. Where clocks change in summer, it uses this computer's time zone if that fits the header.
- `web/` is the React app. Every page address opens it, and it picks the page itself. Long chats are loaded in pieces as you scroll, so even chats with tens of thousands of messages stay fast.

## Chat with an AI copy

Open any chat and press the ✨ button at the top. You write, and an AI answers the way the other person (or people, in a group) texted you.

- First, plain code reads the whole chat and measures how each person texts: message length, how many messages in a row, emoji, how they laugh, favourite words, which script they write in.
- **Read the chat** lets the AI read samples of each person once and write short notes about them. The notes are saved in the app's database, so this runs once per chat.
- For every message you send, the app finds the moments in your real chat that look most like it, and shows the AI how that person really answered.

It needs an AI model running on your own computer. Your chats are never sent anywhere else.

1. Install [LM Studio](https://lmstudio.ai) or [Ollama](https://ollama.com), and download a chat model.
2. Start its server: in LM Studio, **Developer > Start Server**; for Ollama, `ollama serve`.
3. Open the AI chat. The app finds the server by itself.

To choose a server or model, copy `.env.example` to `.env.local` and change it, then restart the app.

The simulated messages are kept in the app's database. They are never added to your export.

## Ask about a chat

Open any chat and press the **?** button at the top. Ask anything: "Where did he go to school?", "What nickname did she call me?", "Who is more outgoing?".

- The first question makes the AI read every message of the chat, one part at a time, and save notes about it. This happens once. If you stop it, it goes on from there next time.
- Every question after that is answered from the saved notes, a search through all the messages, numbers about each person (who texts first, how fast they answer…) and the notes from **Read the chat**, if you ran it. When you add a newer export, only the parts that changed are read.
- Each answer has small numbers like [1]. Click one to jump to that real message.
- Each question can be copied, edited (it is asked again) or deleted. Each answer can be copied or asked again.

It uses the same local AI as the AI copy. The first reading takes one AI call per part, so a chat with 25,000 messages takes minutes, not seconds. Two settings in `.env.local`:

- `LLM_ASK_PARALLEL`: how many parts are read at the same time (default 4). Your AI server must allow as many at once.
- `LLM_ASK_CHARS`: how big a part is (default 16000 characters, about 6000 tokens). Changing it makes the AI read each chat again.

If reading is slow, look at how the model is loaded. The context length should be about 8000 tokens for each part read at once (32768 for 4), not the model's maximum: a huge context fills the graphics card and leaves no room for the model. For a mixture-of-experts model that is bigger than the card, keep the experts on the CPU and give the rest of the card to the expert cache, with about 1.5 GB left free.

## Listen to a chat

Open any chat and press the **headphones** button at the top.

1. Pick **Female** or **Male** for each person, then a voice. Press the speaker to hear it.
2. Pick where to start: the beginning, where you are now in the chat, where you last stopped listening, or a date.
3. Pick a speed, and press **Start listening**.

Each message is read in its sender's voice. The chat scrolls along and marks the message being read. A bar under the chat has play/pause, previous and next message, speed, and follow on/off.

There are two sets of voices. The app looks at the chat and offers the right one first:

- **Nepali** (18 women, 3 men): reads Nepali in Devanagari and Nepali typed in English letters (`k xa` is read as `के छ`), with the English words mixed into it. Made by the [Piper Nepali](https://huggingface.co/rhasspy/piper-voices/tree/main/ne/ne_NP) voice models, about 140 MB.
- **English** (American and British): best for English chats; Devanagari is skipped. Made by the [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) voice model, about 90 MB.

Each set is downloaded once, into `data/.cache/models`, the first time it is needed. After that everything runs on this computer. Emoji are skipped.

Nepali typed in English letters has no fixed spelling, so a rare word or a name can come out wrong. To teach the app a word, add it to the list in `server/nepali-words.ts`.

## Your app data

What you do in the app is saved in one file, `data/meta-rewind.db` (SQLite, built into Node, so nothing to install):

- settings: light or dark, the width of the chat panes, and the chat you last opened (it opens again next time)
- the questions you asked about each chat, and their answers
- your AI chat conversations
- the notes the AI wrote with **Read the chat**, and while reading a chat for **Ask about a chat**
- your voice picks, speed, and where you stopped listening, for each chat

Your exports are only ever read. To start fresh, stop the app and delete `data/meta-rewind.db`. Older versions kept some of this in the browser; it moves into the database by itself.

## Tests

```bash
npm test
```

The tests use made-up sample exports in `tests/fixtures/`, never your own data.

## Notes

- Meta's exports don't include other people's profile pictures, so people are shown with coloured initials.
- Some shared posts and reels in encrypted chats arrive empty in the export. They are shown as "attachment not included".
- This is a personal viewer for your own data. It is not affiliated with Meta.
