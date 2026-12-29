import { mkdir, readdir, readFile, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const skillsRoot = path.join(root, "design/awesome-design-skills/skills");
const agentRoot = path.join(root, ".cursor/skills");

function field(block, key) {
  const match = block.match(new RegExp(`${key}:\\s*"([^"]+)"`));
  return match ? match[1] : "";
}

function section(text, name) {
  const match = text.match(new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## |\\Z)`, "m"));
  return match ? match[1].trim() : "";
}

function scale(source, fallback) {
  const numbers = String(source || "")
    .split("/")
    .map((part) => Number(part))
    .filter((part) => Number.isFinite(part) && part > 0);
  return numbers.length ? numbers : fallback;
}

function spacingFrom(source) {
  if (/8pt|comfortable/i.test(source)) return [8, 16, 24, 32, 40];
  if (/compact/i.test(source)) return [4, 8, 12, 16, 24];
  const numbers = scale(source, [4, 8, 12, 16, 24, 32]);
  while (numbers.length < 5) numbers.push(numbers[numbers.length - 1] + (numbers[0] || 8));
  return numbers.slice(0, 5);
}

function typeFrom(source, h1, body, label) {
  const numbers = scale(source, []);
  if (numbers.length >= 4) {
    return {
      sm: `${numbers[0] / 16}rem`,
      md: `${(numbers[1] || 16) / 16}rem`,
      lg: `${(numbers[2] || 18) / 16}rem`,
      xl: `${(numbers[3] || 24) / 16}rem`,
      xxl: `${(numbers[4] || 32) / 16}rem`,
      xxxl: h1 || `${(numbers[5] || numbers[numbers.length - 1] || 40) / 16}rem`,
    };
  }
  return {
    sm: label || "0.875rem",
    md: body || "1rem",
    lg: "1.125rem",
    xl: "1.5rem",
    xxl: "2rem",
    xxxl: h1 || "2.5rem",
  };
}

function treatment(slug, overview, visual) {
  const text = `${slug} ${overview} ${visual}`.toLowerCase();
  if (slug === "glassmorphism" || text.includes("glass")) return "glass";
  if (slug === "brutalism" || slug === "neobrutalism") return "brutal";
  if (slug === "neumorphism") return "neu";
  if (slug === "claymorphism") return "clay";
  if (slug === "neon" || slug === "cosmic") return "neon";
  if (slug === "flat") return "flat";
  if (slug === "pulse") return "pulse";
  if (slug === "sega" || slug === "pacman") return "pixel";
  if (slug === "dithered") return "dither";
  if (slug === "minimal" || slug === "codex" || slug === "shadcn") return "minimal";
  return "plain";
}

function luminance(hex) {
  const value = hex.replace("#", "");
  if (value.length !== 6) return 1;
  const channels = [0, 2, 4].map((index) => {
    const channel = parseInt(value.slice(index, index + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

const index = JSON.parse(await readFile(path.join(skillsRoot, "index.json"), "utf8"));
const slugs = Object.keys(index).sort();
const catalog = {};

await mkdir(agentRoot, { recursive: true });

for (const slug of slugs) {
  const design = await readFile(path.join(skillsRoot, slug, "DESIGN.md"), "utf8");
  const skill = await readFile(path.join(skillsRoot, slug, "SKILL.md"), "utf8");
  const front = design.split("---")[1] || "";
  const overview = section(design, "Overview");
  const visual = (design.match(/\*\*Visual style:\*\*\s*(.+)/) || [])[1] || "";
  const access = section(skill, "Accessibility");
  const primary = field(front, "primary") || "#111111";
  const surface = field(front, "surface") || field(front, "background") || "#FFFFFF";
  const text = field(front, "text") || "#111827";
  const secondary = field(front, "secondary") || surface;
  const explicitBackground = field(front, "background");
  const background = explicitBackground || (luminance(surface) >= 0.5 && luminance(secondary) < 0.8 ? surface : luminance(surface) < 0.35 ? surface : secondary);
  const h1 = (front.match(/h1:[\s\S]*?fontSize:\s*([0-9.]+rem)/) || [])[1] || "";
  const body = (front.match(/body-md:[\s\S]*?fontSize:\s*([0-9.]+rem)/) || [])[1] || "1rem";
  const label = (front.match(/label-caps:[\s\S]*?fontSize:\s*([0-9.]+rem)/) || [])[1] || "0.875rem";
  const display = (front.match(/h1:[\s\S]*?fontFamily:\s*"([^"]+)"/) || [])[1] || "Gelasio";
  const bodyFont = (front.match(/body-md:[\s\S]*?fontFamily:\s*"([^"]+)"/) || [])[1] || display;
  const mono = (front.match(/label-caps:[\s\S]*?fontFamily:\s*"([^"]+)"/) || [])[1] || "Ubuntu Mono";
  const radiusSm = (front.match(/rounded:[\s\S]*?sm:\s*([0-9.]+px)/) || [])[1] || "4px";
  const radiusMd = (front.match(/rounded:[\s\S]*?md:\s*([0-9.]+px)/) || [])[1] || "8px";
  const spacingSource = (front.match(/spacing:[\s\S]*?sourceScale:\s*"([^"]+)"/) || [])[1] || "";
  const typeSource = (front.match(/sourceScale:\s*"([^"]+)"/) || [])[1] || "";
  const spaces = spacingFrom(spacingSource);
  const type = typeFrom(typeSource, h1, body, label);
  const look = treatment(slug, overview, visual);
  const dark = luminance(background) < 0.35 || luminance(surface) < 0.2;
  catalog[slug] = {
    slug,
    name: index[slug].name,
    overview,
    visual,
    treatment: look,
    dark,
    colors: {
      primary,
      secondary,
      success: field(front, "success") || "#16A34A",
      warning: field(front, "warning") || "#D97706",
      danger: field(front, "danger") || "#DC2626",
      surface,
      text,
      neutral: field(front, "neutral") || surface,
      background,
    },
    fonts: { display, body: bodyFont, mono },
    type,
    radius: {
      sm: look === "pixel" ? "0px" : radiusSm,
      md: look === "pixel" ? "0px" : look === "clay" ? "16px" : radiusMd,
    },
    spacing: spaces.map((value) => `${value}px`),
    border: look === "pulse" || look === "brutal" ? "4px" : look === "minimal" ? "1px" : "1px",
    target: /44px/.test(access) ? "44px" : "36px",
    reducedMotion: /reduced-motion/i.test(access),
    highContrast: /high-contrast/i.test(access),
    accessibility: access,
  };

  const skillDir = path.join(agentRoot, slug);
  await mkdir(skillDir, { recursive: true });
  await copyFile(path.join(skillsRoot, slug, "SKILL.md"), path.join(skillDir, "SKILL.md"));
}

await writeFile(path.join(root, "design-skills.json"), `${JSON.stringify(catalog, null, 2)}\n`);

const css = slugs
  .map((slug) => {
    const skill = catalog[slug];
    const buttonInk = luminance(skill.colors.primary) > 0.55 ? skill.colors.text : "#ffffff";
    return `html[data-design-skill="${slug}"] {
  color-scheme: ${skill.dark ? "dark" : "light"};
  --primary: ${skill.colors.primary};
  --secondary: ${skill.colors.secondary};
  --success: ${skill.colors.success};
  --warning: ${skill.colors.warning};
  --danger: ${skill.colors.danger};
  --surface: ${skill.colors.surface};
  --text: ${skill.colors.text};
  --neutral: ${skill.colors.neutral};
  --page: ${skill.colors.background};
  --button-ink: ${buttonInk};
  --font-display: "${skill.fonts.display}", ${/serif|gelasio|playfair|libre|merriweather|lora|source serif/i.test(skill.fonts.display) ? "Palatino, serif" : "ui-sans-serif, system-ui, sans-serif"};
  --font-body: "${skill.fonts.body}", ${/serif|gelasio|playfair/i.test(skill.fonts.body) ? "Palatino, serif" : "ui-sans-serif, system-ui, sans-serif"};
  --font-mono: "${skill.fonts.mono}", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --text-sm: ${skill.type.sm};
  --text-md: ${skill.type.md};
  --text-lg: ${skill.type.lg};
  --text-xl: ${skill.type.xl};
  --text-2xl: ${skill.type.xxl};
  --text-3xl: ${skill.type.xxxl};
  --space-1: ${skill.spacing[0]};
  --space-2: ${skill.spacing[1]};
  --space-3: ${skill.spacing[2]};
  --space-4: ${skill.spacing[3]};
  --space-5: ${skill.spacing[4]};
  --radius-sm: ${skill.radius.sm};
  --radius-md: ${skill.radius.md};
  --line-width: ${skill.border};
  --target: ${skill.target};
}`;
  })
  .join("\n\n");

await writeFile(path.join(root, "design-themes.css"), `${css}\n`);
console.log(`Wrote ${slugs.length} skills`);
