#!/usr/bin/env python3
"""Build one CSS theme per copied design skill. Themes are not mixed."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / "design" / "awesome-design-skills" / "skills"
OUT_CSS = ROOT / "public" / "skills.css"
OUT_JSON = ROOT / "public" / "design-skills.json"

SERIF = {
    "Gelasio", "Playfair Display", "IBM Plex Serif", "Noto Serif Display",
    "STIX Two Text", "DM Serif Display", "Abril Fatface",
}
DISPLAY = {
    "Archivo Black", "Bangers", "Press Start 2P", "VT323", "Silkscreen",
    "Audiowide", "Limelight", "New Rocker", "Fascinate", "Germania One",
    "Delius Swash Caps", "Delicious Handrawn", "Macondo", "Oswald",
}
MONO_UI = {"Space Mono", "IBM Plex Mono", "VT323", "Silkscreen", "Press Start 2P"}

DARK = {"matrix", "mono", "neon", "cosmic", "enterprise", "tetris", "futuristic", "immersive"}
TREATMENT = {
    "editorial": "editorial",
    "modern": "editorial",
    "refined": "editorial",
    "storytelling": "editorial",
    "brutalism": "brutal",
    "neobrutalism": "brutal",
    "pulse": "brutal",
    "bold": "brutal",
    "glassmorphism": "glass",
    "roku": "glass",
    "neumorphism": "soft",
    "claymorphism": "clay",
    "paper": "paper",
    "sketch": "paper",
    "cafe": "paper",
    "terracotta": "paper",
    "vintage": "pixel",
    "pacman": "pixel",
    "sega": "pixel",
    "tetris": "pixel",
    "dithered": "dither",
    "doodle": "doodle",
    "bento": "bento",
    "geometric": "bento",
    "gradient": "gradient",
    "colorful": "gradient",
    "vibrant": "gradient",
    "power": "display",
    "skeumorphism": "bevel",
    "matrix": "terminal",
    "mono": "terminal",
    "neon": "terminal",
}


def field(text, key):
    match = re.search(rf"^[ \t]*{re.escape(key)}:\s*\"([^\"]+)\"", text, re.M)
    return match.group(1) if match else ""


def bare(text, key):
    match = re.search(rf"^[ \t]*{re.escape(key)}:\s*(\S+)", text, re.M)
    return match.group(1) if match else ""


def font_line(text, label):
    match = re.search(rf"\*\*Typography fonts:\*\*\s*(.+)", text)
    if not match:
        return ""
    found = re.search(rf"{label}=([^,]+)", match.group(1))
    return found.group(1).strip() if found else ""


def luminance(hex_color):
    value = hex_color.lstrip("#")
    if len(value) == 3:
        value = "".join(ch * 2 for ch in value)
    if len(value) != 6:
        return 0.5
    rgb = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    def channel(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (channel(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def stack(name, fallback):
    if not name:
        return fallback
    quoted = f'"{name}"'
    return f"{quoted}, {fallback}"


def fallback_for(name):
    if name in SERIF:
        return 'Georgia, "Times New Roman", serif'
    if name in DISPLAY or name in MONO_UI:
        return "ui-monospace, monospace" if name in MONO_UI else "Impact, Haettenschweiler, sans-serif"
    if "Mono" in name or name in {"Fira Code", "Inconsolata", "JetBrains Mono", "Ubuntu Mono", "PT Mono", "Source Code Pro", "Anonymous Pro", "Overpass Mono"}:
        return "ui-monospace, monospace"
    return 'system-ui, "Segoe UI", sans-serif'


def load_skill(slug, display_name=None):
    text = (SKILLS / slug / "DESIGN.md").read_text()
    overview = re.search(r"## Overview\n\n(.+)", text)
    style = re.search(r"\*\*Visual style:\*\*\s*(.+)", text)
    unquoted = re.search(r"^name:\s*(.+)$", text, re.M)
    return {
        "slug": slug,
        "name": display_name or (unquoted.group(1).strip().strip('"') if unquoted else slug),
        "primary": field(text, "primary") or "#111111",
        "secondary": field(text, "secondary") or "#f4f4f4",
        "success": field(text, "success") or "#16A34A",
        "warning": field(text, "warning") or "#D97706",
        "danger": field(text, "danger") or "#DC2626",
        "surface": field(text, "surface") or "#FFFFFF",
        "text": field(text, "text") or "#111827",
        "display": font_line(text, "display") or font_line(text, "primary"),
        "body": font_line(text, "primary"),
        "mono": font_line(text, "mono"),
        "radius": bare(text, "md") or "8px",
        "space": bare(text, "md") or "16px",
        "h1": "",
        "style": style.group(1).strip() if style else "",
        "overview": overview.group(1).strip() if overview else "",
    }


def theme_css(skill):
    slug = skill["slug"]
    dark = slug in DARK or "dark theme" in skill["style"]
    treatment = TREATMENT.get(slug, "clean")
    primary = skill["primary"]
    secondary = skill["secondary"]
    if dark:
        paper = secondary if luminance(secondary) < 0.25 else "#101218"
        surface = "#171b24" if luminance(skill["surface"]) > 0.5 else skill["surface"]
        text = "#F4F7FB"
        muted = "#C5CED8"
        line = "#3A4354"
    else:
        paper = secondary if luminance(secondary) > 0.72 else "#F7F5F2"
        surface = skill["surface"]
        text = skill["text"] if luminance(skill["text"]) < 0.4 else "#111827"
        muted = "#4B5563"
        line = "#D5D1CB"
    on_primary = "#111111" if luminance(primary) > 0.55 else "#FFFFFF"
    radius = "0px" if treatment in {"brutal", "pixel", "terminal"} else skill["radius"]
    if treatment == "clay":
        radius = "22px"
    if treatment == "editorial":
        radius = "2px"
    shadow = "none"
    border = f"1px solid {line}"
    if treatment == "brutal":
        border = f"3px solid {text}"
        shadow = f"6px 6px 0 {text}"
    elif treatment == "soft":
        border = "0"
        shadow = "10px 10px 24px rgba(0,0,0,.12), -8px -8px 18px rgba(255,255,255,.8)"
    elif treatment == "clay":
        shadow = "0 16px 30px rgba(0,0,0,.12)"
    elif treatment == "glass":
        surface = "rgba(255,255,255,.62)"
        border = "1px solid rgba(255,255,255,.7)"
        shadow = "0 10px 30px rgba(20,20,40,.08)"
    elif treatment == "bevel":
        shadow = "inset 0 1px 0 rgba(255,255,255,.7), 0 2px 0 rgba(0,0,0,.18)"
    elif treatment == "terminal":
        shadow = f"0 0 0 1px {primary}"
    body_font = stack(skill["body"], fallback_for(skill["body"]))
    display_font = stack(skill["display"], fallback_for(skill["display"]))
    mono_font = stack(skill["mono"], "ui-monospace, monospace")
    tracking = "0.08em" if treatment == "editorial" else "0.02em"
    heading_size = "3.4rem" if treatment == "display" else "2.4rem"
    background = paper
    extra = ""
    if treatment == "glass" or treatment == "gradient":
        background = f"linear-gradient(135deg, {paper}, {primary}22 45%, {secondary})"
    if treatment == "dither":
        extra = f"""
html[data-skill="{slug}"] body {{
  background-image: radial-gradient({text}22 0.6px, transparent 0.7px);
  background-size: 4px 4px;
}}"""
    if treatment == "paper":
        extra = f"""
html[data-skill="{slug}"] body {{
  background-image: linear-gradient(180deg, rgba(255,255,255,.35), transparent 28%);
}}"""
    if treatment == "glass":
        extra = f"""
html[data-skill="{slug}"] .panel {{
  backdrop-filter: blur(16px);
}}"""
    return f"""
html[data-skill="{slug}"] {{
  --paper: {paper};
  --surface: {surface};
  --ink: {text};
  --muted: {muted};
  --line: {line};
  --accent: {primary};
  --accent-2: {secondary};
  --on-accent: {on_primary};
  --warn: {skill["warning"]};
  --danger: {skill["danger"]};
  --ok: {skill["success"]};
  --radius: {radius};
  --space: {skill["space"]};
  --shadow: {shadow};
  --border: {border};
  --font-body: {body_font};
  --font-display: {display_font};
  --font-mono: {mono_font};
  --tracking: {tracking};
  --heading-size: {heading_size};
  --page-background: {background};
}}
html[data-skill="{slug}"] body {{
  background: var(--page-background);
  color: var(--ink);
  font-family: var(--font-body);
}}
html[data-skill="{slug}"] h1,
html[data-skill="{slug}"] h2,
html[data-skill="{slug}"] h3 {{
  font-family: var(--font-display);
  letter-spacing: -0.02em;
}}
html[data-skill="{slug}"] h1 {{ font-size: var(--heading-size); }}
html[data-skill="{slug}"] .eyebrow,
html[data-skill="{slug}"] .note-preview {{
  font-family: var(--font-mono);
}}
html[data-skill="{slug}"] .panel,
html[data-skill="{slug}"] .frame,
html[data-skill="{slug}"] input,
html[data-skill="{slug}"] textarea,
html[data-skill="{slug}"] select,
html[data-skill="{slug}"] button {{
  border-radius: var(--radius);
}}
html[data-skill="{slug}"] .panel {{
  background: var(--surface);
  border: var(--border);
  box-shadow: var(--shadow);
}}
html[data-skill="{slug}"] button:not([data-seek]) {{
  background: var(--accent);
  color: var(--on-accent);
  border: var(--border);
  min-height: 44px;
}}
html[data-skill="{slug}"] button.ghost,
html[data-skill="{slug}"] button.nav {{
  background: transparent;
  color: var(--ink);
}}
html[data-skill="{slug}"] button.nav.active {{
  background: var(--ink);
  color: var(--paper);
}}
html[data-skill="{slug}"] button.danger {{
  background: var(--danger);
  color: #fff;
}}
html[data-skill="{slug}"] .eyebrow {{
  letter-spacing: var(--tracking);
  text-transform: uppercase;
  color: var(--accent);
}}
{extra}
"""


def google_href(skills):
    families = []
    skip = {"Anthropic Sans", "Geist", "Google Sans", "Cossette Texte", "Delicious Handrawn"}
    for skill in skills:
        for name in (skill["body"], skill["display"], skill["mono"]):
            if name and name not in skip and name not in families:
                families.append(name)
    query = "&".join(
        "family=" + name.replace(" ", "+") + ":wght@400;600;700" for name in families
    )
    return "https://fonts.googleapis.com/css2?" + query + "&display=swap"


def main():
    index = json.loads((SKILLS / "index.json").read_text())
    skills = [load_skill(slug, index[slug].get("name")) for slug in index]
    skills.sort(key=lambda item: item["name"].lower())
    css = [
        "/* Generated from design/awesome-design-skills. One skill is active at a time. */",
        f'@import url("{google_href(skills)}");',
    ]
    css.extend(theme_css(skill) for skill in skills)
    OUT_CSS.write_text("\n".join(css))
    OUT_JSON.write_text(json.dumps([
        {
            "slug": skill["slug"],
            "name": skill["name"],
            "overview": skill["overview"],
            "style": skill["style"],
        }
        for skill in skills
    ], indent=2) + "\n")
    print(f"wrote {len(skills)} skills")


if __name__ == "__main__":
    main()
