# Design skills

This folder holds a copy of [bergside/awesome-design-skills](https://github.com/bergside/awesome-design-skills), MIT licensed. The license text is in `awesome-design-skills/LICENSE`.

The copy includes:

- `README.md` and `LICENSE`
- `skills/index.json`
- 67 skill folders, each with `SKILL.md` and `DESIGN.md`
- 77 registry example images in `registry-examples/`

Ten example images have no matching skill folder: anime, candy, dark, forest, machine, mars, matcha, minimax, nostalgia, and pragmatic.

## What Fastsudian uses

The hosted page implements the Editorial skill: `awesome-design-skills/skills/editorial/SKILL.md` and `DESIGN.md`.

Editorial fits a study note: serif reading type, a structured grid, and a quiet palette. The page uses those tokens for layout, type, color, spacing, and component states.

The other skills stay in this folder so later work can follow them. They are not mixed into the current page, because the registry asks for one visual metaphor at a time.

Shared rules taken from the skills and applied on the page:

- semantic tokens instead of one-off colors
- visible focus, keyboard use, and 44px touch targets where the chosen skill asks for them
- default, hover, focus-visible, active, disabled, loading, and error states
- empty, loading, and error states
- responsive layout
- reduced motion
- concise labels

Knowledge Funnel screens are not in this branch. Brain Brawl stays out of this YouTube product.
