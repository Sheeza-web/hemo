import { TRANSLATIONS } from "../src/i18n/translations.js";

const langs = ["en", "ur", "ps"];
const enKeys = Object.keys(TRANSLATIONS.en);

let hasError = false;

console.log(`i18n Coverage Check (${enKeys.length} base keys in 'en'):`);

for (const lang of langs) {
  const dict = TRANSLATIONS[lang] || {};
  const langKeys = Object.keys(dict);
  const missing = enKeys.filter((k) => !dict[k] || !String(dict[k]).trim());
  const extra = langKeys.filter((k) => !Object.prototype.hasOwnProperty.call(TRANSLATIONS.en, k));
  const pct = enKeys.length ? (((enKeys.length - missing.length) / enKeys.length) * 100).toFixed(1) : "100.0";

  console.log(`  - ${lang}: ${enKeys.length - missing.length}/${enKeys.length} (${pct}%)`);

  if (missing.length > 0) {
    console.error(`    MISSING in '${lang}': ${missing.join(", ")}`);
    hasError = true;
  }
  if (extra.length > 0) {
    console.warn(`    EXTRA in '${lang}': ${extra.join(", ")}`);
  }
}

if (hasError) {
  process.exit(1);
}

console.log("OK: All languages have 100% key parity with 'en'.");
