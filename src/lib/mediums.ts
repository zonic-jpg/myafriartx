/**
 * One list of mediums for the whole site. The submission form, the admin
 * editor, the Stage-a-room chips, the Discover filter and every label read
 * from here, so they can never drift apart again.
 *
 * `value` is what the database stores (the art_medium type). `label` is what
 * people see. Adding a medium means adding it here, to MEDIA_ENUM in
 * netlify/functions/admin-bridge.mjs, and to the art_medium type in a migration.
 */
export const MEDIA = [
  { value: "oil", label: "Oil" },
  { value: "acrylic", label: "Acrylic" },
  { value: "watercolor", label: "Watercolour" },
  { value: "pastel", label: "Pastel" },
  { value: "ink", label: "Ink" },
  { value: "drawing", label: "Drawing" },
  { value: "painting", label: "Painting" },
  { value: "print", label: "Printmaking" },
  { value: "photograph", label: "Photography" },
  { value: "digital", label: "Digital" },
  { value: "sculpture", label: "Sculpture" },
  { value: "ceramic", label: "Ceramic" },
  { value: "textile", label: "Textile" },
  { value: "mosaic", label: "Mosaic" },
  { value: "installation", label: "Installation" },
  { value: "performance", label: "Performance" },
  { value: "mixed_media", label: "Mixed media" },
] as const;

export const MEDIA_VALUES: string[] = MEDIA.map((m) => m.value);

/** Other spellings people and older records use for the same medium. */
const ALIASES: Record<string, string> = {
  watercolour: "watercolor",
  watercolors: "watercolor",
  watercolours: "watercolor",
  photography: "photograph",
  photo: "photograph",
  printmaking: "print",
  prints: "print",
  mixed: "mixed_media",
  ceramics: "ceramic",
  textiles: "textile",
  textile_art: "textile",
  oils: "oil",
  oil_painting: "oil",
  oil_paintings: "oil",
  pastels: "pastel",
  drawings: "drawing",
  digital_art: "digital",
};

/** A stable key for comparing mediums whatever their spelling or letter case. */
export function mediumKey(raw: string | null | undefined): string {
  const k = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return ALIASES[k] ?? k;
}

/** The label people see: "oil" and "Oil" both read "Oil"; "mixed_media" reads "Mixed media". */
export function mediumLabel(raw: string | null | undefined): string {
  const key = mediumKey(raw);
  if (!key) return "";
  const known = MEDIA.find((m) => m.value === key);
  if (known) return known.label;
  const text = String(raw ?? "").trim().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** True when nothing is selected, or the value is one of the selected mediums. */
export function mediumMatches(selected: string[], value: string | null | undefined): boolean {
  if (selected.length === 0) return true;
  const key = mediumKey(value);
  return selected.some((s) => mediumKey(s) === key);
}
