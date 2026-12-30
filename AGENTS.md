# Instructions for AI coding assistants

These apply to every AI assistant working in this repo: Claude, Codex, Copilot, Cursor and any other.

## Stop: read the design file before you design anything

**Before you write or change anything a person will see, do these in order:**

1. **Read all of [DESIGN.md](DESIGN.md).** Don't work from memory or from an older version.
2. **Look at the style guide picture**, [docs/style-guide.png](docs/style-guide.png).
3. **Find the existing pattern** in DESIGN.md for what you are making (a button, card, list, dialog or heading) and reuse it.
4. **Then build.**
5. **Go through the checklist** at the end of DESIGN.md before you open the pull request.

This covers screens, colors, fonts, icons, spacing, wording, emails, images, charts and court device pages. It covers small changes too.

- Never add a color, font or component that isn't in DESIGN.md.
- If DESIGN.md doesn't cover what you need, or a request goes against it, ask first. Don't guess.
- **To change the design itself, update DESIGN.md in the same pull request.** DESIGN.md is the only place design rules live. Don't start a second style guide.
- `docs/design/` holds old design notes from before the new name and colors. They are history. Don't copy from them.

## Names

- The product is **QuantaTracker**. The logo reads QuantaTracker.
- Preserve compatibility with existing saved games, installed devices and service identifiers. Keep legacy names out of the interface.

## Before you open a pull request

- Run `node --test`.
