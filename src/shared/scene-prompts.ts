/** What the editor is asked when it makes one scene of a video. Pure. */
import type { Join, Look, Word } from './compose'
import type { Learnt, Part } from './parts'
import { BUILD_RULES, CHANGEABLE_RULES, JSON_ONLY, learntFile, oneLine, SOURCE_RULE } from './parts-prompts'

export interface SceneInput {
  width: number; height: number; fps: number; look: Look
  /** What the whole video is about, in the user's words. May be empty. */ about: string
  /** The guide of the user's own style, if they chose one. */ style: string
  /** What happens in this scene, in the user's words. Empty when made from an animation or left to the editor. */ ask: string
  part: { part: Pick<Part, 'name' | 'notes'>; learnt: Learnt; sheets: string[]; code: string[]; /** It was not learnt from a video of this shape. */ newShape: boolean } | null
  /** The scenes of the video in order, with this one marked. */ order: { name: string; here: boolean; words: string[] }[]
  /** Pictures of how the scene before ends and the one after begins. */ before: string | null; after: string | null
  /** Text the user has already written for this scene. */ words: Word[]
  kind: 'first' | 'another' | 'change' | 'fit'; /** For another shape: the size it was made at, and a picture of it there. */ was?: { width: number; height: number; picture: string | null }
  /** How this scene arrives, and how the next one does. */ joins?: { in: Join; out: Join }
  note: string; /** What the version before this one does. */ earlier: string
  tooClose: boolean
}

const KEEP = 'Never use an example’s words, logos, photos, characters or brand names, and never rebuild one example’s scene with new words in it.'

export function scenePrompt(o: SceneInput): string {
  const shape = o.width > o.height * 1.1 ? 'wide' : o.height > o.width * 1.1 ? 'tall, for a phone' : 'square', p = o.part
  const size = `${o.width}×${o.height} (${shape}), ${Number(o.fps.toFixed(3))} frames a second`
  if (o.kind === 'fit') return [
    `You are a senior motion designer. index.html is one finished scene of a video, made at ${o.was!.width}×${o.was!.height}. The same video is also going out at ${size}, and the page is already set to that size. Arrange this scene for it.`,
    o.was!.picture ? `${o.was!.picture} shows the scene as it was made. Open it first.` : '',
    'Fill the new frame as if the scene had been designed for it: move, stack and resize what is there so nothing is cut off, cramped, tiny or left in a small block in the middle. Keep text and anything important at least 7% in from every edge.',
    'Change only the arrangement. Keep the same words and variables with the same ids, the same look, the same pictures, the same movement and timing, and the same length.',
    SOURCE_RULE, BUILD_RULES, CHANGEABLE_RULES, answer
  ].filter(Boolean).join('\n\n')
  if (o.kind === 'change') return [
    `You are a senior motion designer. index.html is one finished scene of a video, ${size}. The user wants one change to it:`, `<change>\n${o.note.trim()}\n</change>`,
    'Make that change well, and leave everything else as it is: the same variables with the same ids, the same look, and the same timing where the change does not touch it.',
    SOURCE_RULE, BUILD_RULES, CHANGEABLE_RULES, answer
  ].join('\n\n')
  return [
    `You are a senior motion designer. Make one scene of a video in index.html, which is set up and waiting at ${size}. ${p ? `It is a "${oneLine(p.part.name)}" animation: it must clearly be that kind of animation and as good as the examples it was learnt from, and look like none of them.` : o.ask.trim() ? 'The user has described it. Build what they describe and nothing else.' : 'The user leaves this one to you: make the scene the video needs most at this point.'}`,
    SOURCE_RULE,
    o.about.trim() ? `## What the video is about\n${o.about.trim()}` : '## What the video is about\nThe user has not said. Write short, believable words that fit any product, without inventing a brand name.',
    o.style.trim() ? `## The user’s style\nTake its pace, type treatment and kind of movement where this scene has the choice. The look variables, the rules below and what was asked for come first, and files it names are not here.\n${o.style.trim().slice(0, 8000)}` : '',
    o.ask.trim() ? `## What happens in this scene\n${o.ask.trim()}` : '',
    o.kind === 'another' ? `## A different version\nThe user has seen a version of this scene and wants another${o.note.trim() ? `, with this in mind: ${oneLine(o.note)}` : ''}. ${o.earlier ? `That one did this: ${oneLine(o.earlier)} ` : ''}Choose another arrangement and other ways through at least two moments.` : '',
    o.tooClose ? 'Your last version came out too close to one of the examples. Start again with another arrangement of the frame, other ways through at least three moments, and other timing within the ranges.' : '',
    p ? `## What was learnt\n${learntFile(p.part, p.learnt)}` : '',
    p?.sheets.length ? `## The examples, for how good it has to look\nOpen them: ${p.sheets.join(', ')}.${p.code.length ? ` Read how they were built: ${p.code.join(', ')}. Take technique from them, never the scene.` : ''} ${KEEP}` : '',
    p?.newShape ? 'The examples have another shape than this video. Rearrange the frame for this shape; do not shrink a wide layout into it.' : '',
    `## Its place in the video\n${o.order.map((s, i) => `${i + 1}. ${oneLine(s.name)}${s.words.length ? `: ${s.words.map((w) => `“${oneLine(w)}”`).join(', ')}` : ''}${s.here ? '  ← this scene' : ''}`).join('\n')}\n${[o.before && `${o.before} is the last moment of the scene before: open it, and start so the cut feels meant, such as from the same place, shape or direction of movement.`, o.after && `${o.after} is the first moment of the scene after: end in a way it can follow.`].filter(Boolean).join(' ') || 'There is nothing beside it yet.'}${arrives(o.joins)} Do not repeat what another scene says.`,
    o.words.length ? `## Words the user has written\nUse them as they are, as the defaults of variables with these ids: ${o.words.map((w) => `${w.id} = “${oneLine(w.value)}”`).join('; ')}. Write any others yourself.` : '',
    `Write for a screen: a few words at a time, large. ${p ? 'Choose ways through each moment from "How it varies" and timings inside the typical ranges.' : 'One idea, told by movement.'}`,
    `Length: about ${p ? Math.min(8, Math.max(p.learnt.length.low, 1.5) + 1).toFixed(1) : '3'} seconds, long enough to read and no longer. Set data-duration on the root and the length at the end of the timeline to match. Another scene follows at once, so do not fade to nothing.`,
    BUILD_RULES.replace('The last line holds for 2 seconds.', 'The last line holds for about a second.'), CHANGEABLE_RULES, answer
  ].filter(Boolean).join('\n\n')
}
const MOVES: Record<Exclude<Join, 'cut'>, string> = { slide: 'sliding in as the scene before slides out', zoom: 'growing into place', fade: 'fading in', sweep: 'behind a panel of the accent colour that crosses the frame', circle: 'inside a growing circle' }
/** The app moves one scene into the next, so a scene must not do it as well. */
const arrives = (j: SceneInput['joins']) => !j ? '' : `${j.in === 'cut' ? '' : ` The app brings this scene in by ${MOVES[j.in]}, over its first half second: have the background and something of the scene there from the first frame, and do not animate a way in for the whole frame.`}${j.out === 'cut' ? '' : ' The app also moves it out at the end, so hold the last frame complete and still.'}`
const answer = `${JSON_ONLY}\n{"name":"two or three words","idea":"one plain sentence: what happens and which ways you chose","faults":[]}`

export function sceneFixPrompt(o: { sheets: string[]; errors: string[]; change: string }): string {
  return [
    `Your scene in index.html has been ${o.errors.length ? 'checked' : 'rendered'}. Judge it as a demanding client would, then fix it.${o.change ? ` The change that was asked for: ${oneLine(o.change)}` : ''}`,
    SOURCE_RULE,
    o.errors.length ? `Faults:\n${o.errors.map((x) => `- ${oneLine(x)}`).join('\n')}` : `Open every sheet: ${o.sheets.join(', ')}. They show the frames in order, each with its number. Look for: frames where something pops or jumps, ghosted or half-drawn letters, a move without blur, an empty or dull stretch, text that is faint, cramped or off-centre, the edge of the background showing, an ending too short to read.`,
    KEEP, BUILD_RULES, CHANGEABLE_RULES,
    'Fix every fault in index.html. If there are none worth fixing, change nothing.',
    `${JSON_ONLY}\n{"name":"","idea":"","faults":["what was wrong in the version you were shown; empty only when nothing was"]}`
  ].filter(Boolean).join('\n\n')
}
