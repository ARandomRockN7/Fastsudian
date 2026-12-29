# Design skills

This folder holds a copy of [bergside/awesome-design-skills](https://github.com/bergside/awesome-design-skills), MIT licensed. The license text is in `awesome-design-skills/LICENSE`.

It also holds a copy of [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md), MIT licensed. The license text is in `awesome-design-md/LICENSE`. That copy is reference material. The hosted page still uses the design-skill choice.

The copy includes:

- `README.md` and `LICENSE`
- `skills/index.json`
- 67 skill folders, each with `SKILL.md` and `DESIGN.md`
- 77 registry example images in `registry-examples/`

Ten example images have no matching skill folder: anime, candy, dark, forest, machine, mars, matcha, minimax, nostalgia, and pragmatic.

## What Fastsudian uses

Each skill is installed for later agent work at `.cursor/skills/<slug>/SKILL.md`. The `DESIGN.md` companions stay in `awesome-design-skills/skills/<slug>/`.

The hosted page can apply any one of the 67 skills. Editorial is the default. The choice stays in this browser. Only one skill is on screen at a time. Each choice applies that skill's `DESIGN.md` tokens, type, spacing, and radius, plus the skill's accessibility and component-state rules.

Shared rules taken from the skills and applied on the page:

- semantic tokens instead of one-off colors
- visible focus, keyboard use, and 44px touch targets where the chosen skill asks for them
- default, hover, focus-visible, active, disabled, loading, and error states
- empty, loading, and error states
- responsive layout
- reduced motion
- concise labels

Knowledge Funnel screens are not in this branch. Brain Brawl stays out of this YouTube product.
