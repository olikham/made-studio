# Choose the editor for every AI action

Approved by the user on 16 December 2026 ("Yes, build it").

## Why

The user has Claude and ChatGPT plans and wants each job to use the plan they choose: "make it so that the
training works for any chatgpt or claude plan/ editor and also you can pick which editor splits the clips and
allways make it so that for any action u can pick which ai plans usage u r using".

## What it does

- Every button that uses an AI plan has a small editor picker beside it: the plan's name and how much of its limit
  is used. It is the project chat's picker without "Manual handoff".
- Each action remembers its own last choice. Until one is made, training and splitting use Claude, and writing and
  research use ChatGPT, as before. An editor that was chosen is never replaced: if it was removed, the picker says
  "Choose an editor" and the button waits.
- Parts have two choices: one editor splits references, another may rebuild, learn and make samples.
- A queued part keeps the editor it was started with, after a restart too. A part queued before this change has no
  editor saved, and keeps using Claude.
- When an editor cannot run (limit spent, signed out, not allowed, removed), only the parts using it wait. The strip
  names it, says when it carries on, and offers another editor. Parts on other editors go on. Nothing changes editor
  by itself.
- An editor that is training or splitting cannot be removed until that stops.

## Safety on ChatGPT (Codex)

| Run | Claude | ChatGPT |
|---|---|---|
| look | Read tool, in its folder | No file tools. The app attaches the pictures and puts the notes in the message |
| none | no tools | no file tools |
| web | web search and fetch only | live web search only |
| build | writes in its folder, safe HyperFrames commands | writes only in its folder, no network, `hyperframes lint` only |

Codex on Windows cannot limit *reading* to one folder, which is why look runs get no file tools at all. A build run
can read other files on the computer, as ChatGPT project edits already can. It cannot start a browser, so it does not
take its own snapshots; the app's comparison pictures do that job. If a look, none or web run tries a command
anyway, it is stopped.

## Approaches

1. **A picker beside each action** (chosen): the choice is visible where it is spent.
2. One settings page for every action: tidy, but the user would not see which plan a button uses.
3. Ask every time: clear, but one more click on everything.

## Not included

Review rounds keep the editor of their edit. Checking limits is already per editor. The app never picks the roomiest
plan by itself.
