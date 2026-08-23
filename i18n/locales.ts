/**
 * Locale registry — the single source of truth for supported languages.
 *
 * Codes are lowercase because they appear directly in URLs (/en-gb/…), which
 * are case-sensitive; `intlLocale` below carries the properly-cased BCP-47 tag
 * for Intl and hreflang, which are not.
 * Pure and dependency-free so it can be imported from schemas, emails,
 * scripts and client code alike.
 *
 * Adding a language (e.g. pt-BR) means: add it here, create
 * messages/<locale>/ with the full namespace set, and translate.
 * Nothing else needs restructuring.
 */

export const locales = [
  "en-gb",
  "en-us",
  "de",
  "fr",
  "es",
  "it",
  "ja",
  "ko",
  "pt",
] as const;

export type AppLocale = (typeof locales)[number];

/**
 * The source catalog every other locale is deep-merged over (ADR-028).
 * British English holds the full key set; `en-us` is a partial override that
 * inherits everything it does not restate.
 */
export const sourceLocale: AppLocale = "en-gb";

export const defaultLocale: AppLocale = "en-gb";

export function isAppLocale(value: unknown): value is AppLocale {
  return (
    typeof value === "string" && (locales as readonly string[]).includes(value)
  );
}

/** Native-language labels for the language selector. Never flags-only. */
export const localeLabels: Record<AppLocale, string> = {
  "en-gb": "English (UK)",
  "en-us": "English (US)",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
  it: "Italiano",
  ja: "日本語",
  ko: "한국어",
  pt: "Português",
};

/** Value for the <html lang> attribute. */
export const htmlLang: Record<AppLocale, string> = {
  "en-gb": "en-GB",
  "en-us": "en-US",
  de: "de",
  fr: "fr",
  es: "es",
  it: "it",
  ja: "ja",
  ko: "ko",
  pt: "pt",
};

/** Open Graph og:locale values. */
export const ogLocale: Record<AppLocale, string> = {
  "en-gb": "en_GB",
  "en-us": "en_US",
  de: "de_DE",
  fr: "fr_FR",
  es: "es_ES",
  it: "it_IT",
  ja: "ja_JP",
  ko: "ko_KR",
  pt: "pt_PT",
};

/**
 * BCP 47 tags for Intl.* formatting APIs. Each English variant maps to its own
 * region so money and dates follow local convention: en-us renders $10.00 and
 * "March 4, 2026", en-gb renders US$10.00 and "4 March 2026".
 */
export const intlLocale: Record<AppLocale, string> = {
  "en-gb": "en-GB",
  "en-us": "en-US",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
  it: "it-IT",
  ja: "ja-JP",
  ko: "ko-KR",
  pt: "pt-PT",
};
