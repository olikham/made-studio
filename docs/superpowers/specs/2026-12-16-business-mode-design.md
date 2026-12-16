# Business tools on or off, and a Home about editing

Approved by the user on 16 December 2026, with one addition: ask for their name on first open.

## Why

Made Studio was made for one editing business and is going to be sold to anyone who edits. "The home page is
currently very business focused", so the business side becomes a choice, and nobody who only edits should meet it.

## What it does

- **Settings › Studio**, the first section, holds "Your name or studio" and the **Business tools** switch. The switch
  works at once.
- **Off for new installs, on for existing data.** A one-time database step decides it, so it holds even if the app is
  never asked. Existing data also keeps "Made by Ollie" as its name.
- **First open:** one question, "What's your name or studio?", with Skip. Asked once, never for existing data.
  Nothing is asked about business.
- **The name** is on delivery notes and review pages, with business on or off. No name, no line. A later account
  sign-up can fill in the same setting. Accounts are not built.
- **Home, off:** greeting, Create a video, the last project, recent projects as pictures, styles, editors, renders.
  A line under the greeting only when a video is due this week. **Home, on:** as before.
- **Off hides:** the five business pages, their commands and dialogs, clients in search, client and price on projects,
  the invoice offer on Deliver, clients, brand kits and invoices in the graph, business settings, and business records
  in the bin. Graph moves under Make.
- **Wording, off:** "Brief received" is "Brief", "Client review" is "Out for review", "client notes" are "feedback".
- **Reminders, off:** deadlines only, on Windows too.
- **Data, off:** hidden, never deleted. The bin stops removing business records, and they get a fresh 30 days when
  business comes back on.
- **Folders, off:** a project with no client exports to `videos/` rather than `no-client/`. A project that already has
  a folder keeps using it, so version numbers carry on and nothing moves.

Deadlines, review pages, delivery folders and the graph stay: any editor needs them.

## Approaches

1. **One switch that every screen checks** (chosen). One app, one rule, in `src/shared/mode.ts`.
2. A separate business edition: two apps to look after, and no way to switch.
3. A checkbox for each page: more settings than anyone wants.

## Left as it is

- The instruction files written for the editors (`CLAUDE.md`, `AGENTS.md`) still say "client video". Changing them would
  change edits. What is written about a project (`PROJECT_CONTEXT.md`, `BRIEF.md`) leaves client and price out when off.
- Prices are in pounds.
- A storyboard can later sit beside Create a video on Home.
