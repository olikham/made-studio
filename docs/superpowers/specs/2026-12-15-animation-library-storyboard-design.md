# Animation library and storyboard: design

**From a conversation with Ollie, 2026-12-15. Approved 2026-12-15. Step 0 is done; Ollie said to start planning step 1.**
Lines marked *(my call)* were not discussed. Everything else Ollie asked for or agreed to.

## Why
Edits made in the app look bad. Editors get still frames and written notes about a reference, then invent their
own version. Nothing in the app holds real knowledge of how a good animation is made, and nothing checks the result.

Ollie wants to build a video piece by piece from **parts** the app has been taught, for example "AI prompting" in a
SaaS edit. A part is learnt from several examples, say five. Clicking it puts it in the storyboard, as a new version
made for that video. It is never a copy of one example, and it must **look like it belongs to the video it is in**.

## Goals
- A new section of the Library for parts, whose only purpose is to be used in edits.
- Upload a reference, have Claude split it, and keep only the pieces Ollie accepts, as examples of a part.
- Parts are sorted into categories and get better as examples are added.
- A new video starts as a storyboard. One click adds a part as the next scene.
- Scenes can also be described by Ollie, or designed entirely by Claude.
- All scenes share one look and flow into each other.

## Not goals
- Supplying parts or examples. The section starts empty and only Ollie adds to it.
- Copying any one example into a video, or copying its sound, logos, photos or wording.
- Footage, sketches or one-off references as custom scenes. Ollie chose written descriptions only.

## What would make this a failure
- Scenes that each look fine but feel like they come from different videos.
- A scene anyone could match to one specific reference video.
- A part losing the quality of movement that made its examples worth saving.
- Ollie having to fix animations by hand, or not being able to tell what the app is doing.

## What the test showed
The test proved that Claude can reach the quality of a good example. It did not test combining several.

The prompting animation in `codex-spec-edit.mp4` (3.4s, 102 frames) was rebuilt outside the app. It scored 0.967
against the original (pass mark 0.92), then took a made-up brand's words, colours and background with no change to
its movement. Ollie judged the quality good, then made two
points: scenes must fit the rest of the video, and a part should learn from several examples and not copy one.

Lessons the build must keep:
- **Measure, then build.** Camera, background and cursor were tracked on every frame. Stills alone were not enough.
- **Compare and correct.** The first version passed the score and still had visible faults. Looking side by side found them.
- The score is mostly background. It can flag a bad rebuild; it can never approve one.
- Background, interface and cursor moved separately. Flattening them into one move would lose the feel.

### The second test: one part from six examples
"AI prompting" was learnt from six examples in Ollie's references, then made fresh for a calendar assistant and a
sales data app. Ollie saw both and chose to go on to planning. The work is kept in `E:\Made Studio Data\parts-test`.

- **Measured ranges worked.** The examples agreed on the order of events and differed in how they did each one.
  Writing down both, with numbers, was enough to make two versions unlike each other and unlike any example.
- **The "too close" check works.** It compares movement over time and where detail sits on screen. Against the
  original, a rebuild scored 0.92 and 0.94, and a rebranded copy 0.88 and 0.66. The new versions never passed 0.27 and 0.33.
- **First tries had faults that only frames showed:** ghosted letters, stepped blur, faint text, an ending too short
  to read. Every scene Claude makes needs the same look, fix and look again.
- **Blur:** HyperFrames' own motion blur took about 17 seconds a clip, against about three minutes for the test's
  method. It covers sliding and zooming, not shapes that stretch, so scenes should move by sliding and scaling.
- **Not tested:** placing a scene between others, sound, and Claude doing all this unaided inside the app.

## The central idea: a part is learnt, then made fresh
Three things are kept apart.

| | Example | Part | Scene |
|---|---|---|---|
| What it is | One piece of a reference | What the examples have in common | A new version in one video |
| Example | Prompting shot from the Codex edit | "AI prompting" | Prompting scene for Northwind |
| Who makes it | Ollie accepts it, Claude rebuilds it | Claude learns it from the examples | Claude makes it for this video |

**What a part learns**
- **Always there:** the idea and order of events, such as type, change the words, move to send, click.
- **The range:** how long, how fast, which easing, how much camera, how much overlap, measured across examples.
- **The options:** the different ways the examples handle each moment, such as a push-in or a whip to the button.
- **What makes it good:** the small details the best examples share.

**How a new scene is made.** Claude starts from the working rebuilds and the measured ranges, never from stills. It
chooses a combination that suits this video's brief, look, length and neighbouring scenes.

**Number of examples**
- One: the part works, but stays close to that example, and says so.
- Two to four: it starts to vary. Five or more: it is marked well trained. *(my call)*
- Adding an example updates the part. Videos already made do not change.

## The video's look
One look per video, shared by every scene. It holds background, colours (text, accent, surface), heading and body
fonts, surface style, corner roundness, shadow strength, and cursor style.

- It fills in from the client's brand kit. Without one, Claude suggests a look from the brief. *(my call)*
- Ollie can change any part, and every scene updates at once with no AI. *(my call)*
- One scene may use the look's dark or light version, for contrast such as a "problem" beat. *(my call)*

## Part 1: the Parts section of the Library
A new first tab in Library. Each tile is a part, playing on hover, with its number of examples. Filter by category,
and search. Opening a part shows its examples, what it has learnt in plain words, and **Add examples**.

### Adding examples
1. Ollie uploads one or more reference videos.
2. The app finds cuts and changes on this computer. Claude looks at the frames and proposes pieces, each with a start,
   end, what happens, and **which part it is an example of**: an existing one, or a new one with a name and category.
3. Ollie sees each piece playing and can accept, reject, trim, join with the next, or move it to another part.
   Nothing is kept without being accepted.
4. Accepted examples wait in a queue and are rebuilt one at a time, in the background. *(my call)*

Categories start as Motion graphics, Text, Interface, Logo and endings, Backgrounds, and Transitions. Ollie can
add, rename and delete them. Deleting one moves its parts to Uncategorised. *(my call)*

### Learning from an example
1. **Measure** on this computer: every frame's camera, layers, cursor, text timing and blur.
2. **Rebuild** with Claude as a working HyperFrames scene. This is study material and is never placed in a video.
3. **Compare** with the original, by score and by paired frames, and correct for up to three rounds. *(my call)*
4. **Learn:** update the part from all its examples together.

An example that cannot be rebuilt well is still measured and its frames kept, but it counts for less, and is marked.

### Approving a part
After learning, Claude makes **two sample versions** in a plain test look, different from each other and from every
example. Ollie approves the part, or sends it back with a note such as "the cursor should be quicker". Notes are kept
as rules for that part. A part can be used once approved; new examples ask for a fresh look at the samples. *(my call)*

### What a part stores
- Its examples: clip, measurements and rebuild.
- What it learnt, Ollie's notes, and its approved samples.
- Its slots: text with sensible lengths, images, logo. Its natural range of length.
- The ways it can start and end, used for joining scenes.
- The shapes it has examples in. It can be made in another shape, and is marked as less certain there.

## Part 2: the storyboard
A new video opens on it, with frame one empty and the parts beside it. Existing videos keep opening as they do now.

```
┌ Look: Northwind ▾  background ■  colours ■■■  fonts Aa ──────── 14.2s ┐
│ PARTS          │ ┌─ 1 ────┐   ┌─ 2 ────┐   ┌─ 3 ────┐                 │
│ ▶ Word intro   │ │ ▶ plays│ → │ ▶ making│ → │ written│   + Add scene    │
│ ▶ AI prompting │ └────────┘   └────────┘   └────────┘                 │
│ ▶ Dashboards   │  Word intro   Prompting    My scene                   │
│ ▶ Logo ending  │  3.1s         3.4s         2.5s                       │
│                ├──────────────────────────────────────────────────────┤
│ + Describe it  │ Scene 2   Heading [What's for dinner?]   [Another take]│
│ + Claude's own │           Typed   [a quick curry     ]                │
└────────────────┴───────────────────────────────── [ Fit together ] ───┘
```

**Clicking a part** adds it as the next scene; it can also be dragged to a position.
1. Straight away, the scene shows the part's approved sample in this video's look, marked as a stand-in.
2. Claude then makes this video's own version in the background and swaps it in. Ollie can carry on adding scenes.
3. **Another take** asks for a different version. Earlier takes are kept and can be chosen again. *(my call)*

Waiting scenes are made in order, so each knows what comes before it. If the limit runs out, stand-ins remain and
still play; making continues later.

**Describe it:** Ollie writes what happens, and the editor builds that and nothing else.
**Claude's own:** Claude designs it from the brief, the look, the neighbouring scenes and any chosen Style.

Scenes are dragged into order. Their lengths add up to the video's length, which is no longer set first. Claude
suggests the words from the brief as it makes a scene; editing words afterwards needs no AI. *(my call)*

## Part 3: fitting scenes together
This is what stops the result feeling like separate clips. It happens at three points.

1. **While a scene is made.** Claude is given the look, the brief, and how the scenes either side end and begin.
2. **Automatically, no AI.** A change to the look updates every scene. Text that is too long shrinks.
3. **Fit together, by the editor.** One button, once the scenes are in. The editor watches the whole video and adjusts
   joins, pace (including to the music's beats), repeated moves, and small differences in look.

Rules for Fit together:
- Scenes belong to their video. **A video never changes a part in the Library.**
- It adjusts scenes and does not redesign them. The app measures movement before and after, and flags a scene that
  changed too much. *(my call)*
- Ollie sees what changed per scene and can put any scene back. A checkpoint is saved first.
- The video can be used without it. It is recommended, not forced. *(my call)*

Afterwards the video opens in the normal editor, where chat, timeline, checks and rendering work as they do now.

## Keeping it original
Before a scene made from a part is shown, the app compares its movement and layout with each example. If it is too close to one, Claude
makes it again. With a single example this cannot be promised, so the part says "close to its only example". *(my call)*

## What happens to what exists
- **Styles and references** guide scenes Claude designs, and nothing else in storyboard videos.
- **Storyboard tab:** replaced for new videos. Old text storyboards still open and work.
- **New video:** storyboard is the default. "Start from footage" keeps today's route for talking-head videos. *(my call)*
- **Templates, components and the registry** stay, after the Parts tab.

## Approaches considered
1. **Parts learnt from several examples, made fresh for each video (chosen).** Original, and fits the video. Every
   library scene costs some of the Claude limit and takes a while to make. Starting from working rebuilds and
   measured ranges is what should keep quality up, and is the main thing still to prove.
2. **One saved animation, reused with new words and colours.** The first version of this design. Instant and
   consistent, but every video repeats the same animation. Ollie ruled it out.
3. **Notes and stills from several examples.** What trained Styles do today. Quick, and the cause of the current
   quality.

## Constraints
- Splitting, rebuilding, learning and making scenes are editing work, so they use Claude.
- Measuring runs locally and must not need Python, which the test used. It is ported to the app.
- HeyGen's paid "reverse" feature is not used.
- Rebuilding is slow and uses the Claude limit. The queue shows progress, can be paused and stopped, survives a
  restart, and stops cleanly at a limit.
- A reference's own photos, logos and wording stay with the example and never reach a scene.
- Files live in the app's data folder under `library/parts`, as components do. The app's existing one-writer
  lock, checkpoints, path checks and Claude tool allow-list apply.

## When things go wrong
- An example that cannot be rebuilt says why, and can be retried, kept as a weaker example, or removed.
- A scene that fails to be made keeps its stand-in, with the reason and **Try again**.
- A font that is not available is replaced by the closest one, and the example's page names it.
- Deleting a part or an example does not affect videos already made. It goes to the Recycle Bin.
- A slot left empty shows on the storyboard and warns before render.

## Order of building
Each step can be judged before the next begins, and Ollie can stop or redirect after any of them.

0. **A second throwaway test.** Take several prompting examples, learn the part by hand as described here, and make two new
   versions for two made-up brands. The question is whether they are as good as the examples without resembling one.
   Ollie supplies or points to the examples.
1. **Parts:** upload, split, accept, measure, rebuild, learn, approve, categories.
2. **Storyboard:** the shared look, clicking parts in, making scenes, other takes, playing the whole video.
3. **Fitting:** Fit together, transitions, described scenes, Claude's own scenes.
4. **Tidying:** New video default, Styles limited to Claude's scenes, guides and help.

## How we know it works
- A part trained on five examples gives two videos two clearly different scenes, both of which Ollie would use.
- Neither can be matched to one example.
- A video of at least five scenes looks like one video to Ollie.
- Clicking a part shows something playing in about a second. Changing the look or words needs no AI.
- Making a video never changes a part, and adding examples never changes a finished video.
- Existing projects open, edit and render as before.

## Left to the builder
File formats, the measuring method, how look settings reach a scene, the limits for "changed too much" and "too close
to an example", and screen details within the app's design standard.
