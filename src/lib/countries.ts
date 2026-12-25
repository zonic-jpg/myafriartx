/**
 * One list of countries for the whole site: the upload form's Country box, the Discover filter and any
 * tidy-up of older records read from here, so a country appears once, spelled one way.
 */
export const AFRICA: string[] = [
  "Algeria", "Angola", "Benin", "Botswana", "Burkina Faso", "Burundi", "Cabo Verde", "Cameroon", "Central African Republic", "Chad",
  "Comoros", "Democratic Republic of the Congo", "Republic of the Congo", "Côte d'Ivoire", "Djibouti", "Egypt", "Equatorial Guinea",
  "Eritrea", "Eswatini", "Ethiopia", "Gabon", "Gambia", "Ghana", "Guinea", "Guinea-Bissau", "Kenya", "Lesotho", "Liberia", "Libya",
  "Madagascar", "Malawi", "Mali", "Mauritania", "Mauritius", "Morocco", "Mozambique", "Namibia", "Niger", "Nigeria", "Rwanda",
  "São Tomé and Príncipe", "Senegal", "Seychelles", "Sierra Leone", "Somalia", "South Africa", "South Sudan", "Sudan", "Tanzania", "Togo",
  "Tunisia", "Uganda", "Zambia", "Zimbabwe",
];

export const REST_OF_WORLD: string[] = [
  "Afghanistan", "Albania", "Andorra", "Antigua and Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan", "Bahamas",
  "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Brazil", "Brunei",
  "Bulgaria", "Cambodia", "Canada", "Chile", "China", "Colombia", "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czechia", "Denmark",
  "Dominica", "Dominican Republic", "Ecuador", "El Salvador", "Estonia", "Fiji", "Finland", "France", "Georgia", "Germany", "Greece",
  "Grenada", "Guatemala", "Guyana", "Haiti", "Honduras", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel",
  "Italy", "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kiribati", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Liechtenstein",
  "Lithuania", "Luxembourg", "Malaysia", "Maldives", "Malta", "Marshall Islands", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia",
  "Montenegro", "Myanmar", "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "North Korea", "North Macedonia", "Norway", "Oman",
  "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar",
  "Romania", "Russia", "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa", "San Marino", "Saudi Arabia",
  "Serbia", "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "South Korea", "Spain", "Sri Lanka", "Suriname", "Sweden",
  "Switzerland", "Syria", "Tajikistan", "Thailand", "Timor-Leste", "Tonga", "Trinidad and Tobago", "Turkey", "Turkmenistan", "Tuvalu",
  "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela",
  "Vietnam", "Yemen",
];

export const COUNTRIES: string[] = [...AFRICA, ...REST_OF_WORLD];

const key = (raw: string | null | undefined) =>
  String(raw ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").replace(/\./g, "").replace(/\s+/g, " ").trim().toLowerCase();

const BY_KEY = new Map<string, string>(COUNTRIES.map((c) => [key(c), c]));

/** Other names people type for the same country. */
const ALIASES: Record<string, string> = {
  usa: "United States", us: "United States", "united states of america": "United States", america: "United States",
  uk: "United Kingdom", "great britain": "United Kingdom", britain: "United Kingdom", england: "United Kingdom", scotland: "United Kingdom", wales: "United Kingdom",
  "ivory coast": "Côte d'Ivoire", "cote divoire": "Côte d'Ivoire",
  drc: "Democratic Republic of the Congo", "dr congo": "Democratic Republic of the Congo", "congo kinshasa": "Democratic Republic of the Congo", "democratic republic of congo": "Democratic Republic of the Congo",
  congo: "Republic of the Congo", "congo brazzaville": "Republic of the Congo",
  "cape verde": "Cabo Verde", swaziland: "Eswatini", "the gambia": "Gambia", "sao tome": "São Tomé and Príncipe", "sao tome and principe": "São Tomé and Príncipe",
  uae: "United Arab Emirates", "czech republic": "Czechia", holland: "Netherlands", "republic of ireland": "Ireland", "south korea": "South Korea", korea: "South Korea",
  turkiye: "Turkey", burma: "Myanmar", "east timor": "Timor-Leste",
};

/** The one spelling of a country, or null when the text is not a country (a city, a state, a typing slip). */
export function canonicalCountry(raw: string | null | undefined): string | null {
  const k = key(raw);
  if (!k) return null;
  return BY_KEY.get(k) ?? ALIASES[k] ?? null;
}

const AFRICAN = new Set(AFRICA);
/** The one spelling of an African country, or null. Artists and works are listed under African countries only. */
export function africanCountry(raw: string | null | undefined): string | null {
  const c = canonicalCountry(raw);
  return c && AFRICAN.has(c) ? c : null;
}

/** True when both values name the same country, whatever their spelling or letter case. */
export function sameCountry(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = canonicalCountry(a), cb = canonicalCountry(b);
  if (ca && cb) return ca === cb;
  return key(a) !== "" && key(a) === key(b);
}
