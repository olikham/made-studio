# Editor layout and the reference picker: design

**Direction agreed with Ollie in chat, 2026-12-14, from a sketch.**

## Intent
References were small squares in the right-hand column, hidden behind a second tab once a conversation
started. Ollie wants them much bigger, easier to see, and chosen from a view that covers most of the
screen. Also wanted: the conversation and references in the middle, and the video down the whole right side.

## Layout
- Left: assets, scenes, brief, parameters (unchanged).
- Middle: the conversation, with the references above the message box.
- Right: the video, full height. It starts wider for landscape videos than for vertical ones.
- Bottom: the timeline, under the left and middle only, so it never shortens the video.
- `Ctrl+Alt+]` hides the panel on the right, which is now the video. The conversation is always there.

## References in the conversation
- Before the first message: the chosen references fill the middle, large.
- After it: a strip above the message box with previews, the style and a References button.
- Files dropped on either open the picker with those files chosen.

## The picker
- Covers most of the window. Tiles are 260 px or taller, in rows, and keep their own shape.
- Hover plays a clip, a click chooses it, and a corner button opens it full size with sound.
- Views: Everything, Library, Styles, In this video. Search covers names and tags.
- Library means the assets filed under Reference videos. A file already in the video shows once.
- Files from the computer go to this video only, not to the library.
- One saved style can be chosen, from large cards.
- Nothing changes until "Use references". Closing discards. Unticking never touches the library.

## Approaches considered
1. **A large view over the editor (chosen).** Ollie's idea: big when choosing, gone when editing.
2. A references tab in the middle. Always there, but competes with the conversation.
3. A wider side panel. Least work, still cramped for vertical video.

## Not goals
Choosing from footage or music in the library, notes on references, changes to how editors use references.
