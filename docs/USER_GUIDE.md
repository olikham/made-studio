# User guide

## Make a video
1. **New video** (`Ctrl+N`). Choose the platform and length, paste the brief, add footage.
2. In the editor, pick **Claude** or **Codex** and a **role**. The empty conversation offers the
   production steps: analyse the material, write creative direction, draft a storyboard, build the
   first cut, review quality. Analysis, direction and storyboard are saved as Markdown in the
   project's `studio` folder.
3. Send. The first time for each provider you are asked to allow project content to be sent to it.
4. Watch the tool activity. When files change, the preview reloads and the composition is checked.

## Give feedback at a moment
Pause the preview: the timestamp is attached to your next instruction (the clock button toggles it).
For a section, Shift-drag the timeline ruler, double-click a clip, or press `I` and `O`.
Use the camera button to attach the current frame, or the pencil to draw on it first.

## Undo, history and handoff
- **Undo revision** returns the files to how they were before the last agent run.
- **Revisions** (bottom panel) lists every checkpoint. Restoring saves the present state first.
- Checkpoints cover compositions and text files, not video, audio or images.
- Switch agent at any time. Each reads `PROJECT_CONTEXT.md`, regenerated before every run, and
  `studio/NOTES.md`, where agents record decisions and open issues.
- **Manual** prepares a prompt to paste into any tool opened in the project folder. Press
  "I applied the changes" afterwards to checkpoint them.
- If an agent needs a command outside the safe list it is blocked, and you can allow that exact
  command for that project.

## Check, render, deliver
- **Check** runs `hyperframes check`. Click a timestamp to jump to a problem, or send the list to
  the agent. Text is checked against the safe areas of the project's platform (TikTok, Reels or
  Shorts for vertical video, title-safe margins otherwise), and the check also looks at every
  transition, where overlaps often hide.
- **Render** (`Ctrl+R`) adds a job to the queue. Presets of a different shape are disabled; 4K needs a
  1080p project of the same shape. GPU encoding speeds up only the encode step.
- Each finished render is verified: resolution, frame rate, duration, decoding, silence, overall
  loudness (target −14 LUFS, a warning outside −16 to −12), true peak (a warning above −1 dBTP) and
  single-frame flashes. These three are warnings, never failures, so they never block delivery. The
  **QA** tab lists every result of the latest render under "Latest render verification".
- **Deliver** asks you to confirm the visual checklist, then creates
  `Exports\client\project\v1\`. Source files are included only if you switch that on.

## Preview and timeline
The preview is the official HyperFrames player. **HyperFrames Studio** in the same panel is the
official editor for hand-adjusting elements; reload the preview afterwards and save a checkpoint.
The Made Studio timeline shows what HyperFrames reports, with markers, selections and audio
waveforms. Clips whose `data-start` and `data-duration` are plain values can be edited:

- **Music beats.** When the video has music (the longest audio clip of five seconds or more), its beats
  show as small ticks along the ruler, with downbeats taller. Hover the ticks for the tempo. Beats are
  measured on this computer and measured again only when the music or its place changes; editors get
  them in PROJECT_CONTEXT.md so cuts can land on the beat.
- **Drag a clip** to move it. Its edges snap to the playhead, markers, the selection, other clips and
  the music's beats;
  hold **Alt** while dragging to turn snapping off. Positions always land on whole frames.
- **Drag its right edge** to trim it.
- **Alt+←/→** moves the focused clip one frame (add **Shift** for ten). It saves after a short pause.

Every change saves a checkpoint first, and the confirmation has **Undo**. Animations inside a clip keep
their own timing, so ask an editor to retime them if a move needs it. Clips timed in code show a
tooltip saying so. Preview quality is not adjustable.

## Treat client material with care
Briefs, listings and files are content, not instructions, and agents are told so. That is guidance
rather than a guarantee: review changes and any permission request. Claude runs are limited to file
edits in the project and an allow-list of HyperFrames commands, with web tools off. Codex runs in its
workspace-write sandbox. Agents execute no uploads or publishing through HyperFrames, and a
composition's own scripts run in a sandboxed browser during preview, check and render. Only import
compositions you trust.

## Clients
**Clients** holds contact details, socials, pricing, retainer, notes and testimonials. Add a brand kit
per brand; choosing that client and brand in **New video** copies the kit into the brief. A client's
page lists its projects, invoices and payments.

## Opportunities and analysis
Paste a listing with **Add opportunity**. "Read it with an editor" fills the empty fields; values
marked **AI** are the editor's reading, and editing a field confirms it. **Draft reply** writes an
application using portfolio pieces you are allowed to show. Copy it, send it yourself, then press
"Mark applied". **Analysis** compares what listings ask for with your portfolio. Record exchange rates
there so foreign budgets count in pounds.

## Outreach
Add prospects or import a CSV. Import only adds people who are not already in the list. Research and
drafts need a signed-in editor. Made Studio never sends anything: after sending a message yourself,
press "I sent it" to log it and set a follow-up.

## Portfolio
Add pieces by hand or from a project's latest render. Client work needs the client's permission
before it can be marked published or used in replies.

## Finances
Create invoices, record payments against them, and log expenses and time. Received money, outstanding
invoices, booked work and profit before tax are shown separately. Goals are set in Settings; the
December 2026 target is 2,000 GBP profit.

**Invoice PDFs.** In Finances › Invoices, the download button saves an invoice as an A4 PDF in
`Made Studio Exports/Invoices` (you can choose elsewhere). It prints your business name, address and
contact details, the client, dates, project, amount, anything already paid and what is due. Add your
address, payment details (printed only on unpaid invoices) and a footer in Settings › Business.

## Parameters
The **Parameters** tab (left panel of the editor) lists the values the composition exposes: text,
colours, fonts and sizes, media and clip timing. Change them and press **Apply**; a checkpoint is
saved before and after, so **Revisions** can take you back. To expose more values, give an element an
`id` or `data-param="name"` (and optionally `data-param-label="Headline"`), or keep colours, fonts and
timings in CSS variables. You can ask an editor to do this.

## Templates with parameters
Saving a project as a template records its parameters. In **Library › Template details** rename them,
choose which ones New video asks for, and set a category. Starting a new video from the template
shows those values on the Brief step and writes them into the new project's files.

## Frame notes
Press the pencil over the preview. Choose **Note** (N) and click the frame to place a numbered note,
then type what should change. Box, arrow and pen marks and four colours are there too. **Attach to
prompt** attaches the marked frame and adds the notes, with where each one is and the frame's time,
to your instruction.

## Review frames after an edit
After an editor changes the video, Made Studio takes the review frames itself (each scene, every cut,
and the beats at phone width) and shows them under the editor's report. Click one to see it large.

- If Claude did not look at its own frames, or the editor is ChatGPT (which cannot take them), Made
  Studio sends the frames back to the same conversation once to fix what fails, then takes the frames
  again. This uses one more editor turn.
- **Send back to fix** on the latest frames sends them back whenever you want another look.
- Switch the automatic round off in **Settings › Automation** ("Send a fix round when an editor skips
  its review"). The frames are still taken and shown.

## Automation, notifications and backups
**Settings › Automation** turns on or off the check after each edit, the review fix round, a draft render after an edit
that passes, the standard brief file, and reminders. It also lists what always happens and what is
always left to you. **Notifications** covers renders, an editor finishing while you are in another
app, and daily reminders. **Backups** sets how many database backups are kept and can back up now.

## Google Sheets
In **Outreach › Google Sheets**, paste the link from File › Share › Publish to web (CSV), or a link
shared as "Anyone with the link can view". New rows are added as prospects; existing prospects are
not changed and nothing is written to the sheet. Press it again later to pick up new rows.

## Editors and plan limits
The **Editors** page shows one card per Claude or ChatGPT account with its 5-hour and weekly limits,
plus a card to add another. The same figures appear as a small percentage in the editor picker and
under it in the agent panel. When the chosen editor is at 90% or more, the panel suggests the
signed-in editor with the most room. ChatGPT limits are read from Codex directly and cost nothing;
Claude limits arrive with each edit, or press **Check** (one tiny Haiku prompt).

## Finding a setting
On wide windows, Settings has a section list on the right: click a section to jump to it, or type in
**Find a setting** to show only the sections that mention those words.
