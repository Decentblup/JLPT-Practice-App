# N2 文法道場 — JLPT N2 grammar drills

A spaced-repetition (Anki-style) web app for the grammar section of the JLPT N2.

- **172 N2 grammar points**, each with meaning, formation and notes on easily confused patterns.
- **10 different example sentences per point** (1,720 total), each with an English translation.
- Questions in real test formats: **問題7** (choose the form for the blank) and **問題8** (put four pieces in order, pick the ★ one). Any sentence can appear in either format, wrong options are reshuffled from a pool, and recently seen sentences are skipped, so you can't memorise the question.
- New points each day (default 10): you study all of them first, then get quizzed. Wrong answers come back in minutes, right ones after growing intervals. The day resets at 4:00.
- Progress is saved in your browser's local storage. Use **Settings → Copy progress** to back it up or move it to another device.

## Run it

It's a static site with no build step. Open it through any static server:

```bash
python3 -m http.server 8791
```

then go to http://localhost:8791.

## Adding questions

Grammar data lives in `data/g01.js` … `data/g11.js`. Each question is one string:

```
segment/segment/[answer|wrong1|wrong2|wrong3]/segment。#English translation
```

- `/` splits the sentence into the chunks used for 問題8 ordering questions.
- `[...]` marks the answer. The extra choices after `|` are optional; without them, wrong options come from the point's `x` list.
