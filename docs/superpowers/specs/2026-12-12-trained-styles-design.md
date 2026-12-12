# Trained styles: design

**Approved by Ollie in chat, 2026-12-12.**

## Intent
Ollie makes one definitive style from reference videos. Claude learns it once, asks a few questions if
they help, and every later edit follows it, with any Claude model. The point is that videos come out in
Ollie's look without explaining it each time. Today that means filling nine text boxes, and each editor re-derives
the style from raw examples, so results drift.

## What "remembers" means
Claude cannot be trained permanently. What lasts is a guide on this computer: plain words, exact
measurements, the user's decisions and key frames. Every editor reads it before every edit. Nothing in it
depends on a model.

## How it behaves
- **Make:** name it, add videos or images (button or drop), press Train.
- **Train:** Made Studio measures each reference locally (shots, cut rate, sound and tempo, speech, frame
  sheets), then Claude looks at the frames and writes the guide. Up to five questions, every one skippable.
  Claude cannot hear music, so it asks about it when it matters.
- **First training** becomes the style as soon as the questions are done.
- **Retrain:** new references refine the style and never average it. A real clash is asked about; a
  skipped clash keeps the current style. The changes are shown, before and after, and wait for Keep or Discard.
- **Edit:** click any part of the guide to change it. That part is then locked: training never changes it
  until it is unlocked.
- **Decisions** (answers to questions) are kept, shown to Claude in later trainings, and never asked again.
- **History:** every training and edit is a version. Going back to one is itself a new version.
- **Use:** unchanged. A project using the style gets the latest guide on its next edit.
- Training only runs when Train is pressed, on the Claude plan, with consent already given in Settings.

## Removed
Links and per-example notes. The editors get key frames and measurements instead of copies of whole
videos (an example that has never been studied is still copied, so a style works before training).

## Approaches considered
1. **Measure locally, Claude writes a guide, questions, then a guide (chosen).** Model-independent,
   editable, cheap to reuse.
2. Keep sending raw examples to every edit. No training step, but slow, costly and different each time.
3. A generated Claude skill per style. Ties the memory to one tool; ChatGPT editors could not share it.

## Not goals
Learning from finished edits, sharing styles, sample renders during training.

## Left to the builder
Wording, layout details, file layout inside the style's folder.
