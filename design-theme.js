const STORAGE_KEY = "fastsudian-design-skill";
const DEFAULT_SKILL = "editorial";

function luminance(hex) {
  const value = String(hex || "").replace("#", "");
  if (value.length !== 6) return 1;
  const channels = [0, 2, 4].map((index) => {
    const channel = parseInt(value.slice(index, index + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function loadFonts(skill) {
  const families = [...new Set([skill.fonts.display, skill.fonts.body, skill.fonts.mono])];
  const query = families.map((family) => `family=${encodeURIComponent(family)}&display=swap`).join("&");
  let link = document.querySelector("#design-fonts");
  if (!link) {
    link = document.createElement("link");
    link.id = "design-fonts";
    link.rel = "stylesheet";
    document.head.appendChild(link);
  }
  link.href = `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

function applySkill(catalog, slug) {
  const skill = catalog[slug] || catalog[DEFAULT_SKILL];
  const root = document.documentElement;
  root.dataset.designSkill = skill.slug;
  root.dataset.treatment = skill.treatment;
  root.dataset.reducedMotion = skill.reducedMotion ? "true" : "false";
  const muted = luminance(skill.colors.text) > 0.5 ? "#d1d5db" : "#4b5563";
  root.style.setProperty("--muted", muted);
  root.style.setProperty("--line", skill.colors.text);
  root.style.setProperty("--focus", skill.colors.primary);
  loadFonts(skill);
  const select = document.querySelector("#design-skill");
  if (select) select.value = skill.slug;
  const note = document.querySelector("#design-skill-note");
  if (note) note.textContent = skill.overview;
  try {
    localStorage.setItem(STORAGE_KEY, skill.slug);
  } catch {
    // The page still applies the skill when this browser blocks storage.
  }
}

export async function startDesignSkills() {
  const response = await fetch("/design-skills.json");
  const catalog = await response.json();
  const select = document.querySelector("#design-skill");
  if (select) {
    select.innerHTML = "";
    Object.values(catalog)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((skill) => {
        const option = document.createElement("option");
        option.value = skill.slug;
        option.textContent = skill.name;
        select.appendChild(option);
      });
    select.addEventListener("change", () => applySkill(catalog, select.value));
  }
  let saved = DEFAULT_SKILL;
  try {
    saved = localStorage.getItem(STORAGE_KEY) || DEFAULT_SKILL;
  } catch {
    saved = DEFAULT_SKILL;
  }
  applySkill(catalog, catalog[saved] ? saved : DEFAULT_SKILL);
  return catalog;
}
