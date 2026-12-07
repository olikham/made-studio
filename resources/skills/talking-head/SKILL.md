---
name: talking-head
description: Made Studio's own workflow for talking-head, podcast and interview footage cut into tight vertical (9:16) clips in HyperFrames - pick the story, cut dead air, fillers and false starts on silent frames, hide every cut with a "camera" change (punch-in, single, two-shot, split screen, reaction), then captions. Use whenever a project has someone talking on camera, podcast or interview footage, or the brief asks for a short, reel, clip or highlight from talking footage. HyperFrames only: no After Effects or Premiere.
---

# Talking head (HyperFrames)

The house taste for turning raw talking footage into a tight clip, built entirely as a HyperFrames
composition. Everything happens in `index.html`: there is no After Effects or Premiere here.

## Format
- **Vertical 1080×1920 unless the brief says otherwise.** Faces in the upper third with headroom; never cut
  the top of a head off, and keep captions clear of the platform's bottom UI.

## 1. Know the footage before cutting
- Read `studio/FOOTAGE.md`. Made Studio has already transcribed every clip on this machine: lines with
  times, **cuttable pauses** (0.3 s or more), **filler words** (um, uh, "you know"…), **likely retakes**
  (a line that starts the same way as the one before) and the shots. Word-level timings are in the
  `words.json` file it names.
- Open the overview sheets it lists to see each angle, who sits where and any burned-in overlays.

## 2. Choose the story
- Start on a clean sentence. Drop mid-sentence fragments at the head and throat-clearing setups the next
  line repeats ("Where I want to start is…").
- Cut tangents that add nothing if the sentences still join cleanly around them.
- Of two takes of the same line, keep the better one (usually the last).
- End on a complete thought, before the next topic starts.
- Write the plan in `studio/ANALYSIS.md` (or the report): which lines stay, which go and why.

## 3. Cut on silence, not on transcript times
- Transcript word times drift by up to ~0.3 s. Put every in and out point in a real gap: check the audio
  around each cut (`ffmpeg -ss A -to B -i clip -af astats` or `silencedetect=n=-45dB:d=0.08`) and move
  the point into the quiet. A cut at -25 dB is inside a word.
- Tighten gaps over ~0.4 s, but keep a beat after a punchline or before a reveal.
- Remove fillers and stray words between sentences (a lone "But" before the real "And").
- Never cut inside a word or on a breath mid-sentence. 10 ms audio fades at every cut; no jumps in level.

## 4. Build the cut in HyperFrames
- One `<video class="clip">` per kept segment on the same track, back to back, each with `data-start`,
  `data-duration` and the source offset (`data-media-start`), following the render contract in CLAUDE.md.
- Recompute the root `data-duration` to the new length.
- Map each kept line's file time to film time and list the cuts in your report (cut, source range, what
  is said).

## 5. Cameras: every cut gets a camera change
With one wide angle the "cameras" are crops of the frame; with real angles use them first.
- Shot types, all as CSS on the clip's video or a wrapper: **single** (chest-up, about `scale(1.5)`),
  **tight** punch-in (about `scale(1.85)`), **two-shot** (two neighbours, full height), **split** (two
  people stacked, guest on top, each half a wrapper with `overflow:hidden`), **wide**.
- **Every audio edit point gets a camera change** (single to tight, or to a two-shot), so no jump cut is
  ever visible.
- Cut to whoever is speaking a few frames before their first word.
- Quick back-and-forth (several short turns in a few seconds) goes split-screen instead of ping-ponging.
- Long monologues change shot every ~1.5–4 s on sentence ends; punch in on the punchline.
- Reaction shots of listeners on a big line or a pause (~1–2 s), never over the setup.
- Reveal the guest on their name in the intro.
- Shot changes are hard cuts (no animated zoom) unless the brief asks for movement.

## 6. Passes
Work in passes and do only the pass asked for: **v1** is the story, the cuts and the cameras. Captions,
titles, callouts, B-roll, music and sound come in later passes when asked. When building everything at
once is asked: word-by-word captions in one sans with tight tracking and one accent colour, a short hook
title, a name tag on the guest's reveal, stats as callouts under the captions.

## 7. Check
Follow "After you edit" in CLAUDE.md: `hyperframes check`, then `hyperframes snapshot --review` and look at
every frame: faces framed, no head cut off in a split, captions inside safe areas, nothing doubled or
clipped in the sound (re-transcribe a draft render if unsure). Report the timeline as a short table, the
shot list, what was removed and why, and the new runtime against the raw runtime.
