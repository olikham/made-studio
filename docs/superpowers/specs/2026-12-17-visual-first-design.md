# Visual first: composing a video from animations

**2026-12-17. Ollie approved the look and asked for stage 1, keeping the living background, the mouse trail and the
animations, then stages 2, 3, 4 and 5. Stages 1 to 5 are built. Stage 6 is not.**
Lines marked *(my call)* are proposals Ollie has not discussed.

## Why
Made Studio will be sold as the future of editing: you compose your own timeline from animations. Making money from
editing with it is no longer the aim. Today the process is words and forms, so the app hides the thing being sold.

Ollie asked for "a much simple more visual process for every single part of the app".

## What the app is like now
Measured on 17 December in the real app at 1600×940, with business tools off. Screens include the sidebar.

| Screen | Words | Buttons | Fields |
|---|---|---|---|
| New video, all three steps | 215 | 25 | 13 |
| New video, brief step with a template | 115 | 7 | 21 |
| Editor, timeline open | 172 | 65 | 3 |
| Editor, storyboard with three scenes | 215 | 76 | 19 |
| Editor, QA open | 261 | 67 | 4 |
| Settings, first screenful | 309 | 36 | 8 |
| Editors | 109 | 18 | 0 |
| Home | 87 | 20 | 0 |
| Assets | 79 | 29 | 1 |

- New video shows no picture or video at all.
- The current storyboard is seven text boxes per scene. Composing from animations (steps 2 and 3 of the
  [storyboard design](2026-12-15-animation-library-storyboard-design.md)) is not built.
- Ollie's animation library is empty: no uploads and no trained parts. A buyer's would be too.

## Rules for every screen
1. **Show it.** Anything with a look is chosen by a picture or a playing video, never from a list of names.
2. **One thing at a time.** One question and one main button per screen.
3. **No explaining.** No sentences under headings or fields. Help appears on hover.
4. **Choose for them.** Sensible defaults, with the rest behind "…".
5. **No inner workings.** No HyperFrames, STORYBOARD.md, composition, agent, or frame rate on the main path.
6. **A word limit, tested.** A test opens each screen and fails if it goes over. The user's own words do not count.

Words stay where they protect someone: errors, deleting, spending AI allowance, and permission requests. Icons always
have a name on hover and for screen readers, and main buttons keep a word. *(my call)*

## The look
Approved by Ollie on 2026-12-17 from these pictures, with one correction: "i still want the really cool background and
cool mouse trail and really aesthetic animations". The pictures were drawn without them. Their videos are placeholders.

[Home](2026-12-17-visual-first-look/1-home.png) ·
[Start](2026-12-17-visual-first-look/2-start.png) ·
[Compose](2026-12-17-visual-first-look/3-compose.png) ·
[Teach an animation](2026-12-17-visual-first-look/4-teach.png) ·
[Export](2026-12-17-visual-first-look/5-export.png)

- **The user's videos are the colour,** standing on the living background. Pointing at one throws its colour on the page.
- **Amber means act or selected:** the main button, the chosen tile, progress.
- **Covers and tiles are large,** in their true shape, with small corners and a short name underneath.
- **Kept:** the aurora, the constellation, planet and meteors on Home, the comet trail, the click waves, glass panels,
  the greeting, dark theme, amber accent, the Made Studio lettering.
- **Motion is part of the product.** Screens arrive and answer with it. It stays off in the editor and the graph, on
  page changes made by keyboard, and for anyone who has asked their computer for less motion.
- The light theme and the other accents follow the same rules. *(my call)*

## Approaches
1. **Trim the words on today's screens.** Quickest. It stays a set of forms, only quieter.
2. **Rebuild the main path around composing, then apply the rules everywhere else (recommended).** More work, but the
   first thing a buyer sees is the thing being sold.
3. **A separate simple mode.** Keeps today's app untouched. Two versions of every screen to look after, and buyers would
   still meet the old one.

## The new main path
**Start → Compose → Export**

### Start
Three shapes drawn to scale: tall, wide, square. One click opens Compose. No form.

| Asked today | Where it goes |
|---|---|
| Project name | "Untitled", renamed by clicking it in the editor |
| Platform, width, height | The shapes; custom size behind "…" |
| Frame rate | 30, changed behind "…" |
| Target length | The scenes add up to it |
| Start from template | Playing tiles under the shapes |
| Style | Compose, in Look |
| Brand guidelines | Compose, in Look: logo, colours and font |
| Brief and extra direction | One optional box in Compose: "What's it about?" |
| Editor | The last one used, shown as a small badge |
| Project type | Removed from the form |
| Deadline, client, price | Project details; client and price only with business tools on |
| Footage | Dropped onto Start, which opens today's talking-head route |

### Compose
- **The video** is large, in the middle.
- **Animations** are playing tiles at the side. Click one and it becomes the next scene.
- **The timeline** is a row of playing scenes. Drag to reorder, drag an edge to change length.
- **Click a scene** to edit its words on the picture, ask for another take, or type one change.
- **Look** is a strip of colours, font and logo. Changing it updates every scene.
- A new scene shows the animation's sample straight away while the real one is made, with a ring for progress.
- Checks run by themselves. A problem is a dot on its scene.
- **Fine-tune** opens today's tracks, chat, parameters and QA for people who want them. *(my call)*

### Export
A preview, shapes to tick, one button. Quality, format and frame rate sit behind "…".

## Teaching an animation
Drop videos in. Each piece plays as a tile: keep or skip. Pieces sort into groups by picture. Two samples play side by
side: approve, or say what is wrong. Progress is a ring on the tile. The editor choice becomes a badge.

## Everything else
| Screen | Becomes |
|---|---|
| Sidebar | Nine entries become Home, Animations and Media, with Settings at the bottom |
| Home and Projects | One screen: your videos as playing covers, and New |
| Editor | Opens by clicking a video |
| Library | Animations first. Templates and Styles as tabs. Components and the registry move to Fine-tune |
| Assets | Media: a wall of pictures. Tags and filters on demand |
| Render queue | A ring in the title bar that opens the list |
| Editors | A usage ring in the title bar; accounts are managed in Settings |
| Graph | Found with Ctrl+K |
| Settings | Five picture tiles: You, Look, AI, Export, Advanced |
| First open | Skip the name question. Make a first video from included animations |
| Business tools | Same rules, last, and only if Ollie still wants them in what is sold |

Word limits *(my call)*: Start 12, Compose 40, Export 15, Home 20, Animations 25, Media 20, a Settings section 60.

## Order
Each stage is usable and can be judged before the next.

**Stage 1 as built:** Home, Start, the sidebar and the title bar as above. Measured words: Home 10, Start 6. The old
list and board of projects is still there, from Home's "…" menu or Ctrl+K, for dragging videos between stages. Business
reminders sit behind a bell on Home. `tests/e2e/words.mjs` holds the word limits; Media (40) and Animations (25) are
measured empty and tighten when those screens are rebuilt. Editors still have their own page, opened from the ring.

**Stage 2 as built:** Start's plain shapes open Compose; footage and templates still open the full editor. Choices made
while building *(my calls)*:
- Each scene is a page of its own that reads its words and the look from outside, so changing either never asks an
  editor. Every version is kept in the project's `studio/takes`, and the order, look and words in `studio/compose.json`.
- A change shows on screen before it reaches the disk. Saving and the history follow behind it.
- 18 fonts come with the app, so a look is the same on every computer.
- A request an editor has finished with is never sent twice, even if its result could not be saved.
- Scenes in the row are still pictures; only a scene still being made plays, so a long row stays light.
- A problem the checks find is a dot. **Fix it** asks the editor, only when pressed.
- Tested with a stand-in editor and test animations. How good real scenes are waits for the first approved animation.

**Stage 3 as built:** one path from a dropped video to a learnt animation. Measured words: an empty page 15, the wall 11
with Ollie's own library, keep or skip 2, sorting 5, one animation 5. `tests/e2e/parts.mjs` holds limits for them.
Choices made while building *(my calls)*:
- One clip at a time, large, as in the picture. Choices are remembered if it is closed part way.
- Groups are suggested by the editor that split the video; a clip is dragged onto a picture to move it.
- **Learn** is at the end of sorting, so there is nothing else to find. It still never starts unasked. **Later** is beside it.
- The rules and numbers an animation learnt are kept, behind its "…" menu.
- The tab is called Animations, and "part" is no longer used on screen. Templates, Components and the registry keep their
  tabs until stage 5.

**Stage 4 as built:** a join between every two scenes, and Export. Measured words: Export 4. Choices made while
building *(my calls)*:
- Six joins drawn by the app, picked from small moving pictures. No editor is asked, so they are instant and free. The
  earlier scene is held on its last frame meanwhile, so no length changes. A new scene arrives as the last one did, at
  first a slide. Videos from before keep their cuts.
- The editor is told how a scene arrives and leaves, so it does not animate the same thing twice.
- Other shapes work straight away by showing scenes whole. Arranging them for a shape is a separate press, because it
  uses the plan. Arranged scenes are kept in `.studio/fits/`, outside undo, and belong to one version of a scene. One
  whose words are missing or cut off is never used; the scene stays shown whole and the shape says why.
- The full editor keeps its own render box, for GPU, 4K and hook variants.
- **Not built:** an editor that watches the whole video and adjusts its joins and pace by itself.

**Stage 5 as built:** every remaining row of the table above except Business tools. Measured words:
Media 3, Animations 11, Templates 11, Styles 6, Exports 4, the accounts list 7, Settings 7, and at most 39 in any place
inside it (Shortcuts). The first open shows under 20. Choices made while building
*(my calls)*:
- Nothing is asked on first open. The name is a box in Settings › You.
- With no videos yet and an approved animation in the library, Home plays up to four of them, one of each kind first.
  One press makes a wide video of them in Compose. The scenes are the approved samples, so no editor is asked.
- **No animations are included yet:** only Ollie adds them. Once some are approved,
  `node scripts/include-animations.mjs` lists them and `node scripts/include-animations.mjs "Name"` puts one in
  `resources/animations`, which every copy of the app adds to its library once. References, their names and notes are
  never copied, and a sample that was flagged as too close to a reference is left out.
- Help that was a sentence under a setting now shows when its name is pointed at, and is still read by screen readers.
- The lists of what is always automatic and what is always left to the user are in the guide, not in Settings.
- Components and the registry are **Blocks** in the full editor.

1. **Start, Home and the sidebar,** plus the word-limit test. Until stage 2, Start opens today's editor.
2. **Compose:** the animation tray, scenes, the shared look, editing words, other takes. This is the product.
3. **Teaching an animation,** simplified. Ollie trains the first real ones here.
4. **Joining scenes** so a video feels like one piece, then **Export.**
5. **The remaining screens,** and a first open with included animations.
6. **Business tools,** if they stay.

Stage 2 can be built with test animations but only judged with real ones. Training can start now in Animations.

## Open before selling
- **Starter animations.** The earlier design says the library starts empty and only Ollie adds to it. Proposed change:
  Ollie trains and approves a starter set, and it ships with the app. Only the app's own versions ship, never the
  reference videos. Whether learning from other people's videos is acceptable in a paid product needs a proper check.
- **Buyers' AI accounts.** Anthropic's terms say third-party developers may not offer Claude.ai sign-in in their own
  applications or route requests through users' plans; products should use API keys. There is an exception for an
  unmodified Claude Code program that the user signs into. Whether this app fits it is unclear, so ask Anthropic.
  ChatGPT's terms have not been checked. [Source](https://code.claude.com/docs/en/legal-and-compliance)

## How we know it works
- From New to a first scene playing: two clicks and no typing.
- Someone who has never seen the app makes a five-scene video without being told how.
- Every screen is within its word limit.
- Existing projects still open, edit and render.
