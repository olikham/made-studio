---
name: advanced-motion
description: Made Studio's guide to advanced, fluid motion in HyperFrames - camera rigs that never stop, one object carried through the whole film, match-cut morphs, whips, dives, orbits, liquid glass, oversized type, iris wipes and how to check the result frame by frame. Use for every motion graphics edit, spec ad, launch film or kinetic type, and whenever the person asks for crazy, fluid, smooth, advanced or high-energy motion, or gives references that move a lot.
---

# Advanced motion (HyperFrames)

How to make motion that feels expensive. Taste skills (like `mograph`) decide the look and the copy;
this one decides how things move. References the person gave win over both.

## Why edits come out stiff

Almost always the same cause: **each element is animated on its own, in place**. A word fades in, holds,
fades out, then the next one starts. Every beat begins and ends at zero speed, on a frame that does not
move. Polishing the eases does not fix that. The structure has to change:

1. **The film is one move.** Plan the whole film as one path through a world bigger than the frame, not
   as scenes in a row. Something is always travelling when a beat changes.
2. **Nothing stops between beats.** The next move starts while the last is still fast. Speed may drop to
   a slow drift while a line is read. It reaches zero only once or twice, on purpose, right before a hit.
3. **One object is carried all the way through.** A dot becomes a button becomes a ball becomes the logo.
   Choose it first. Every transition is something that object does.
4. **Three things move in every shot, at different speeds:** the camera, the subject, and the ground
   (colour, light, depth layers). One of them is always big enough to change a third of the frame.
5. **Scale changes are violent.** Go from a 40 px dot to a shape larger than the frame, from type that
   runs off both edges to a small line. If everything on the sheet is the same size, it is flat.

## The rhythm

Contrast makes speed readable. Work in pulses of about 0.8 to 1.4 s:

`gather (2-4 frames back, slower, smaller) → burst (4-9 frames, most of the distance) → settle (long tail, small overshoot) → drift, already leaning towards the next move`

- A burst covers at least half the frame, or changes scale by 3x or more.
- At least a quarter of the film is bursts. No drift lasts over about 0.7 s in a film under 15 s.
- A hold still needs a big mover. While a word is read, throw one object from the film's world (a photo, the product,
  a ticket) into the empty part of the frame, turning in 3D, and let the next burst fling it out.
- The next gather starts inside the last settle. Never: settle, pause, go.
- A line is readable when it is nearly still relative to the **frame**, so let the camera travel with it.
  It needs about 0.25 s a word. The world behind keeps moving while it is read.

## The moves

Use at least seven different ones in 12 s, and never the same one twice in a row. Each must be caused by
something on screen.

| Move | How it is built | What makes it good |
| --- | --- | --- |
| **Follow cam** | The camera is glued to the tip of something being made: text being typed, a line being drawn, a ball thrown | Zoom 1.6-2.4x, tip at 60% of the frame, so the frame races. Camera lags the tip by 2-3 frames, then passes it |
| **Dive** | The camera falls into an object until its colour fills the frame; that fill is the next ground | Zoom 1 → 14 or more in 0.45 s, accelerate only (`in5`). Cut the ground at the fastest frame. The next thing is already moving outwards |
| **Pull-back reveal** | Start so close it is unreadable, then pull away fast | 8x → 1x in 0.6 s `outExpo`. What looked like a background turns out to be a letter or a button |
| **Match-cut morph** | Two objects share centre, size and speed on the cut frame | One container changes radius, width and colour in one tween. Its contents blur-swap halfway. Never crossfade two boxes |
| **Throw and catch** | An object leaves one layout and lands in the next one | Arc path, stretched along its speed, 5-8% overshoot, and what it lands on reacts |
| **Orbit** | Items on a tilted ring round a word: big, sharp and in front when near, small and blurred behind the word when far | Enter spinning fast (about 300° a second) and decay to 40. The word sits between near and far items by z-index |
| **Word dial** | Lines on a large wheel, hinge off frame, one line level with a marker | Rotate by one step with a slight overshoot. Neighbours are dimmer and curved away. The ground tint changes on every click |
| **Push-apart** | An object drops into a sentence and the words shove aside to make room | Words move on the contact frame, each a frame later than its neighbour, with a spring |
| **Stamp** | A ball or pill bounces along and leaves a letter at each hit | Squash 1.35 × 0.7 on contact, letters jump from the hit, the ball ends as the full stop |
| **Smash type** | Words too big for the frame, hard on the beat, cropped by the edges | 120-250% of the frame's width, moving sideways 200-500 px a second while held, then a whip out |
| **Colour drag** | A colour change follows the object over the ground or through the letters | The edge is a moving shape, never a fade |
| **Blob iris** | A liquid edge swallows the frame from the object's position | `MK.blob` as a clip path, radius `in3` then `out3`, wobble .25 at the start → .05 |
| **Liquid lens** | A glass capsule slides over a line and bends what is under it | See below. It must travel and change what it passes |
| **Whip** | The whole frame smears sideways or up into the next place | 5-7 frames, horizontal blur only, same direction and speed on both sides of the seam |
| **Counter-move** | Ground and subject travel in opposite directions | Doubles the felt speed for free. Use it under every slide |
| **Light sweep** | A streak or glow crosses on a burst and leaves the subject lit | 4-6 frames, on the seam, once or twice in a film |

Not allowed as defaults: even radial bursts, random shards, particle clouds, tunnels, glitch text,
glowing rings with nothing causing them, and elements that just float.

## Building it

**One scene for everything that touches.** A scene cannot animate another scene's elements, so a film
made of one continuous move is one or two long scenes with a world inside, not eight short ones.

**`assets/motion-kit.js`** (in this skill's folder: copy it into the project's `assets/`) has the parts
that are hard to get right. All are pure functions of time.

```js
const cam = MK.path([                       // speed is continuous through every key
  { t: 0,    x: 540,  y: 960,  zoom: 3.2, rot: -6 },
  { t: 0.7,  x: 1400, y: 960,  zoom: 1.6, rot: 2 },   // flows through, no stop
  { t: 1.25, x: 2600, y: 700,  zoom: 1.1, rot: 0 },
  { t: 1.7,  x: 2640, y: 700,  zoom: 14,  rot: 0 },   // dive
])
MK.drive(tl, LENGTH, (t) => {
  const c = cam(t)
  world.style.transform = MK.camera(c)
  far.style.transform = MK.camera({ ...c, x: c.x * 0.4, y: c.y * 0.4, zoom: 1 + (c.zoom - 1) * 0.4 })
  const v = MK.speed(cam, t, 'x'), s = MK.stretch(v)
  ball.style.transform = `translate(${bx}px, ${by}px) scale(${s.along}, ${s.across})`
})
```

- `path` is for the camera and for anything thrown. Put keys where things **are**, not where they stop.
  Add `hold: true` only for a real stop.
- Chained tweens on one property stop at every join. That is the stutter people call "PowerPoint".
- Write one style from one place: either `render(t)` owns an element's transform or GSAP does, not both.
- `spring(t - hit, 0.6, 2.6)` for reactions: what is hit must move on the frame it is hit.
- Round nothing. Use `will-change: transform` on the world and on text that is scaled.
- Text zoomed more than 3x goes soft. Set it large and scale it down at rest.

**Motion blur.** Root: `data-motion-blur="on" data-motion-blur-shutter="240" data-motion-blur-events="on"`
(`events` because the moves are set from `render(t)`). Do not add your own CSS blur to the same move.
Put `data-motion-blur="off"` on lines being read if they go soft.

**Liquid lens** that renders the same every time: put the line in twice. The second copy sits inside the
capsule (`overflow: hidden`, large radius), counter-moved so it lines up, scaled 1.18 about the capsule's
centre and in the accent colour or another word. Add a 2 px light inner edge on top, a soft dark one below,
and a thin bright rim that slides with the capsule. Moving the capsule now reveals, enlarges and recolours
the letters. Give the capsule `MK.stretch` on its speed and a spring when it stops.

**Liquid joins.** Wrap shapes in an SVG filter (`feGaussianBlur` 18-26, then `feColorMatrix` alpha
`0 0 0 22 -9`) and they merge and split like drops. Keep text outside the filtered group.

**Depth.** Three layers at least: far (0.4x camera, blurred 8-14 px), subject (1x), near (1.5x, blurred
10-20 px, allowed to cross the lens on bursts).

## Plan before code

Write `studio/STORYBOARD.md` first, as a table with a row for every pulse: time, the move's name, what the
carried object does, **camera from → to with numbers**, what the ground does, and the exact state on the
last frame, which is the first frame of the next row. If two rows do not join up, fix that before building.

Then build the **skeleton**: the camera, the carried object and the grounds, with plain type. Look at it.
Only when the skeleton already feels good do UI, photos and polish go in.

## Check it like this

1. `npx hyperframes snapshot --range a,b --frames 12` on **every** seam. Neighbouring frames must look like one
   move. Any frame that is empty, or that shows two unrelated layouts, is a broken seam.
2. Snapshot the whole film at 2 frames a second and look at it as one sheet. Each frame should differ from
   its neighbour in scale, position or ground. Three alike in a row means that stretch is dead.
3. Compare with the references' motion strips. Say honestly which is stronger, and where.
4. `npx hyperframes check`, then read every line of copy at the size of a phone.
5. Look at every frame of every seam once, not every third: things that start small in the centre can flash for a
   single frame before they fly out. Start them off frame, or at full size with the camera close.

| Symptom | Fix |
| --- | --- |
| Feels like slides | Beats start and end at rest. Overlap them, and give the seam to the carried object |
| Busy but not fluid | Too many small moves. Delete half and make one of them cross the frame |
| Fast but unreadable | The line moves against the frame. Let the camera ride with it |
| Floaty | No gather before bursts, or long eases both ways. Accelerate later and harder |
| Mechanical | Everything lands together. Offset parts by 1-3 frames, with trailing parts still moving |
| Cheap | Default shadows and glows, or the same pop on everything. Take effects out, not motion |
| Jump at a seam | Positions match but speeds do not. Match both |
