# Edit quality: review loop, beat map, platform checks

## Why
Edits come back with problems Ollie has to catch by eye. December editing is mostly Claude, with
ChatGPT (Codex) when Claude usage runs out; from January it will be Claude only. The goal is fewer weak
edits reaching Ollie, without spending editor usage on rounds that were not needed.

## Goals
1. **Review loop (option C).** After an edit, Made Studio takes the review frames itself and shows them
   under the editor's report. If the editor did not look at its own frames (Claude skipped
   `snapshot --review`, or any Codex edit, which cannot take snapshots), Made Studio sends one automatic
   fix round with the frames. A "Send back to fix" button sends a round on demand.
2. **Beat map.** For a project with music, the beats, downbeats and tempo show on the timeline, clip
   moves and trims snap to them, and editors get them in PROJECT_CONTEXT.md.
3. **Platform checks.** The composition check uses the project's platform for safe areas and samples
   at transitions. Render verification adds loudness against the platform target and single-frame
   flashes.

## Non-goals
- No new editing features (splitting clips, adding clips).
- No change to how Claude is told to self-review in CLAUDE.md: it already runs `snapshot --review`.
- No cloud audio analysis: `--quality best` uploads to HeyGen and is never used.

## Anti-goals
- An automatic round on every edit. That would double usage on Claude's plan for nothing.
- Beats filed as user markers, burying Ollie's own markers.
- Any check that blocks delivery on a guess: loudness and flash findings are warnings, never failures.

## Approaches (review loop)
- A. Always run a fix round: thorough, costs a turn on every edit.
- B. Show frames, round only on click: cheapest, relies on Ollie noticing.
- **C. Chosen.** B, plus an automatic round only when the editor did not review its own frames
  (Claude skipped it, or Codex). Ollie always sees the frames; usage is only spent when the review was missing.

Beat map and platform checks each had one sensible way (below).

## Design

### 1. Review loop
- **When:** a completed run with the role `editor`, `motion`, `sound` or `revision` that changed
  composition files (the existing `edited` flag in `runner.ts`).
- **Frames:** Made Studio runs `hyperframes snapshot <dir> --review --json --output .studio/review/<sessionId>/<round>`
  and records the sheet paths (review-beats.jpg, review-seam-NN.jpg, review-phone.jpg), project-relative.
- **Did the editor review?** While the run streams, the runner watches tool events: a Bash or
  PowerShell call whose command includes `hyperframes snapshot` and `--review` and finished `ok`
  counts as reviewed. Codex never counts as reviewed.
- **Automatic round:** if not reviewed, and the new Automation setting "Fix round when an editor skips
  its review" is on (default on), the runner resumes the same editor conversation (the run's native id) in the
  same session with the sheets attached (Claude: listed as files to open; Codex: `--image=`) and a fixed
  prompt: study each image against the quality bar in CLAUDE.md/AGENTS.md, the brief and the direction;
  fix what fails; if nothing fails, change nothing and say so. At most one automatic round per run.
  After the round, a checkpoint is saved and the frames are taken again.
- **Event:** a new `AgentEvent` `{ t: 'review', round: number, images: string[], reviewedByEditor: boolean, error?: string }`.
  The agent panel shows the sheets as thumbnails (click to enlarge) under the report, labelled
  "Editor reviewed its frames" or "Review round sent: the editor had not looked at its frames".
- **Send back to fix:** a button on the latest review event starts a normal `revision` run (resume on)
  with those sheets attached and the same fixed prompt. It uses the existing composer/request path.
- **Failure:** if the snapshot fails (no browser, timeout), the event carries the error, no round is sent,
  and the run still finishes normally.
- **Order:** edit → review frames → (round → checkpoint → frames again) → existing check-after-edit.
- **Stop:** the Stop button cancels the round like any run.

### 2. Beat map
- **Source:** `hyperframes audio --dir <dir> --element <clip> --only beats,downbeats,bpm --quality local --json`,
  which reports in film time. The music clip is the longest audio clip on the timeline that is at least
  5s long. No such clip: no beat map.
- **Cache:** `.studio/beats.json` with the clip's file, size, mtime, start and length; recomputed only
  when one changes. Runs in the background after the timeline loads; never blocks the editor.
- **IPC:** `beats.get({ projectId }) → BeatMap | null` with `{ file, bpm, beats: number[], downbeats: number[] }`.
- **Timeline:** a thin beat lane along the ruler: short ticks for beats, taller ticks for downbeats,
  tooltip with the tempo. Beats and downbeats join the snap targets for moving and trimming clips
  (Alt still turns snapping off).
- **Context:** PROJECT_CONTEXT.md gets a "Music beats" section: file, tempo, downbeat times, and beat
  times (at most 200, two decimals).

### 3. Platform checks
- **Check flags:** `validate(dir, platform)` adds `--safe-zone=<tiktok|reels|shorts>` for those
  platforms and `--safe-zone=standard` otherwise, plus `--at-transitions --max-transition-samples=24`.
  Every caller passes the project's platform.
- **Loudness (render verification):** `hyperframes audio <render> --only loudness --json`.
  Target −14 LUFS integrated for every platform preset. "Loudness" warns outside −16 to −12 LUFS,
  "True peak" warns above −1 dBTP. They replace the volumedetect "Audio clipping" row when the
  measure works; otherwise the old row stays.
- **Single-frame flashes (render verification):** `hyperframes measure cuts <render> --json`. Each
  `not_cuts` entry of kind `flash`, and any shot shorter than two frames apart from the first and last,
  is a warning: "Single-frame flash at 3.20s". Measure failing leaves the row out. (Verified on a
  generated one-frame white flash: measure reports it as `not_cuts: [{ t: 2, kind: "flash" }]`.)
- **QA tab:** the "Latest render verification" row lists the render's warnings and failures underneath
  it, each with its detail, so loudness and flash findings are visible without opening the render queue.

## Calls made by Claude (check these)
- One automatic round at most, default on, with a setting to turn it off.
- "Reviewed" means the snapshot command ran; it does not try to prove the images were opened.
- The longest audio clip of 5s or more is the music.
- −14 LUFS for every platform, ±2 LU tolerance; −1 dBTP true peak.
- Transition samples capped at 24 so the after-edit check stays quick.
- Loudness and flash findings are warnings, never failures.

## Left to the builder
- Exact JSON shapes of `snapshot --review --json` and `measure cuts --json` (verify against the pinned
  CLI and write the parsers to them, with unit tests on captured output).
- Styling of the beat lane and review thumbnails, following the made-studio-design skill.

## Testing
- Unit: review-detection from tool events, round decision (claude reviewed / skipped / codex / setting
  off), beat cache invalidation, context section, check flags per platform, loudness and flash parsing
  into QaItems.
- E2E against the built app with the example project plus a generated click track: beat lane drawn,
  snapping to a beat, review event rendered from a stored session. A live edit is not run in tests.
