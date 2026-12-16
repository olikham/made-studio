/**
 * One-click instructions a professional editor gives most often, written out in full so every editor
 * gets the same precise brief. Which ones show depends on what the project has and what is selected.
 */
import { plainPrompt } from './mode'
import type { RoleId } from './types'

export interface QuickEdit { id: string; label: string; hint: string; role: RoleId; text: string }

export interface QuickContext {
  /** Business is on, so there may be a client to please. */
  business?: boolean
  /** A range or a moment is attached to the request. */
  moment: boolean
  /** The footage log found speech. */
  speech: boolean
  /** The project has music with measured beats. */
  music: boolean
  /** The project has imported video footage. */
  footage: boolean
  /** Something has been built already (an editor changed the composition). */
  built: boolean
}

const VIDEO: (QuickEdit & { when?: (c: QuickContext) => boolean })[] = [
  { id: 'hook', label: 'Stronger hook', hint: 'Rework the first three seconds', role: 'editor',
    text: 'Make the first three seconds a stronger hook. Open on the most surprising, valuable or emotional moment of the video (use studio/FOOTAGE.md to find the strongest line or shot), with movement and a clear message before 1.0s. Cut anything slow at the start: greetings, logos, fades from black, set-up. Keep the rest of the video as it is unless the new opening needs a bridge.' },
  { id: 'pace', label: 'Tighten pacing', hint: 'Cut dead air, trim long shots', role: 'editor',
    text: 'Tighten the pacing of the whole video without losing meaning. Use the pauses in studio/FOOTAGE.md to cut every silence of 0.3s or more out of speech, remove false starts, repeats and filler words, and shorten any shot or hold that outstays its information (short-form: a new visual every 1.5–3s). Cover each jump cut with a punch-in, B-roll or a graphic. Keep the target length unless the brief allows shorter, and list every cut with its old and new times.',
    when: (c) => c.built },
  { id: 'beat', label: 'Cut to the music', hint: 'Land cuts and moves on the beats', role: 'editor',
    text: 'Retime the edit to the music using the beat and downbeat times in PROJECT_CONTEXT.md: put scene changes on downbeats, land key words and entrances on beats, and make the biggest moment hit the strongest downbeat. Move nothing more than half a beat unless a scene needs it. Keep speech intact: never cut inside a word to hit a beat.',
    when: (c) => c.music && c.built },
  { id: 'captions', label: 'Add captions', hint: 'Word-timed, from the transcript', role: 'motion',
    text: 'Add social-style captions to every spoken line, timed to the words in studio/FOOTAGE.md (speech on the timeline is in film time in PROJECT_CONTEXT.md). Two to five words per group, one line, the active word emphasised in the brand colour, bold and readable at phone size, inside the platform safe area and clear of faces. Match the house style and brand fonts. Check every group in the snapshots for timing and readability.',
    when: (c) => c.speech },
  { id: 'motion', label: 'Polish the motion', hint: 'Eases, staggers, holds', role: 'motion',
    text: 'Do a motion polish pass over the whole video: every entrance ease-out (power3 or expo) and every exit quicker than its entrance, staggers of 40–80ms on groups, no linear moves, no element that sits completely still for more than two seconds (add a slow drift or scale), holds long enough to read (0.3s per word, never under 1s for a key line), and positions matched across cuts so each beat leads into the next. Change timings and eases, not the design.',
    when: (c) => c.built },
  { id: 'audio', label: 'Mix the audio', hint: 'Loudness, ducking, fades', role: 'sound',
    text: 'Mix the audio to a professional standard: speech around -14 LUFS integrated (use hyperframes normalize-audio), music 12–18 dB under speech and ducked while anyone talks, back up between lines, 10–20ms fades on every audio cut, no peaks above -1 dBTP, music that ends on a phrase rather than mid-bar, and sound effects only where something visible happens. Measure the result with hyperframes audio and report the numbers.',
    when: (c) => c.built },
  { id: 'colour', label: 'Match the colour', hint: 'Consistent, natural grade', role: 'editor',
    text: 'Make the footage look consistent and professional. Measure each clip with hyperframes measure look, compare candidate grades with hyperframes grade-compare, and apply a subtle, natural grade with hyperframes media-treatment so every shot matches in exposure, white balance and contrast. Skin must look like skin. Keep graphics and brand colours untouched.',
    when: (c) => c.footage && c.built },
  { id: 'finish', label: 'Finishing pass', hint: 'Everything a client would notice', role: 'editor',
    text: 'Do a finishing pass as the last editor before the client sees this. Go through the quality bar and the editing craft rules in CLAUDE.md / AGENTS.md one by one and fix everything that falls short: the hook, pacing and dead air, readability and hold times, safe areas, anything clipped or overlapping, brand colours and fonts, captions, the audio mix, colour consistency, transitions and the ending held for at least 1.5s. Then review the snapshots twice. Report what you fixed, by timestamp.',
    when: (c) => c.built }
]

const MOMENT: QuickEdit[] = [
  { id: 'm-tighten', label: 'Tighten this', hint: 'Cut what drags here', role: 'editor',
    text: 'Tighten this part: cut pauses, filler and anything that drags, keep every word that carries meaning, and close the gap so what follows moves up. Cover any jump cut.' },
  { id: 'm-punch', label: 'Make it hit harder', hint: 'More energy and emphasis', role: 'motion',
    text: 'Make this moment hit harder: stronger emphasis on the key word or image, a sharper entrance landing on a beat if there is music, a punch-in or scale accent, and a sound hit if it suits the style. Keep it in the house style; no gimmicks.' },
  { id: 'm-read', label: 'Fix readability', hint: 'Size, contrast, hold', role: 'motion',
    text: 'Make the text here easy to read on a phone: at least 64px headlines and 40px supporting text at 1080 wide, strong contrast over the footage (add a subtle shade if needed), fewer words on screen at once, and a hold of 0.3s per word after the last word lands.' },
  { id: 'm-transition', label: 'Smoother transition', hint: 'Better flow into the next beat', role: 'motion',
    text: 'Improve the transition here so this beat flows into the next: match positions or motion direction across the cut, time it on a beat if there is music, and keep it 6–15 frames. Prefer a clean cut with matched motion to a showy effect.' },
  { id: 'm-shot', label: 'Better shot', hint: 'Pick a stronger clip', role: 'editor',
    text: 'Replace what is on screen here with a stronger shot from the footage. Use studio/FOOTAGE.md and the overview sheets to choose the clip that best shows what is being said, keep the timing and the audio as they are, and frame it well (faces on the upper third, nothing important under the platform interface).' },
  { id: 'm-remove', label: 'Remove this', hint: 'Cut it and close the gap', role: 'revision',
    text: 'Remove this part from the video and close the gap so the cut is invisible: the sound must not jump mid-word, and the shots either side should not look the same (punch in or cut away if they do). Keep the rest of the timing intact.' }
]

/** The quick edits that make sense now, most useful first. */
export function quickEdits(c: QuickContext): QuickEdit[] {
  if (c.moment) return MOMENT
  return VIDEO.filter((q) => !q.when || q.when(c)).map(({ when: _when, ...q }) => ({ ...q, hint: plainPrompt(q.hint, c.business ?? true), text: plainPrompt(q.text, c.business ?? true) }))
}

export interface PathStep { id: 'analyse' | 'direction' | 'storyboard' | 'build' | 'review' | 'fix'; label: string; done: boolean }

/** The road from brief to delivery, and how far this video is along it. */
export function pathSteps(p: { analysis: boolean; direction: boolean; storyboard: boolean; built: boolean; reviewed: boolean; openIssues: number }): PathStep[] {
  return [
    { id: 'analyse', label: 'Analyse', done: p.analysis || p.built },
    { id: 'direction', label: 'Direction', done: p.direction || p.built },
    { id: 'storyboard', label: 'Storyboard', done: p.storyboard || p.built },
    { id: 'build', label: 'First cut', done: p.built },
    { id: 'review', label: 'Review', done: p.reviewed },
    { id: 'fix', label: 'Fix', done: p.reviewed && p.openIssues === 0 }
  ]
}
