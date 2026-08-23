import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { locales, sourceLocale } from "@/i18n/locales";
import { loadMessages } from "@/i18n/load-messages";
import { formatMinorAmount } from "@/lib/i18n/format";
import {
  findDuplicateKeys,
  findEmptyValues,
  findExtraKeys,
  findIcuMismatches,
  findMissingKeys,
  flattenMessages,
  type FlatMessages,
} from "@/lib/i18n/check";

const messagesDir = path.resolve(__dirname, "..", "messages");

const manifest = JSON.parse(
  readFileSync(path.join(messagesDir, "manifest.json"), "utf8"),
) as { complete?: string[]; partial?: string[] };
const completeLocales = new Set(manifest.complete ?? []);
const partialLocales = new Set(manifest.partial ?? []);

function namespaceFiles(locale: string): string[] {
  const dir = path.join(messagesDir, locale);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort();
}

function loadCatalog(locale: string, files: string[]) {
  const catalog: FlatMessages = {};
  const problems: string[] = [];
  for (const file of files) {
    const raw = readFileSync(path.join(messagesDir, locale, file), "utf8");
    const namespace = file.replace(/\.json$/, "");
    for (const dup of findDuplicateKeys(raw)) {
      problems.push(`${locale}/${file}: duplicate key "${dup}"`);
    }
    const { flat, invalidTypes } = flattenMessages(JSON.parse(raw), namespace);
    for (const key of invalidTypes) {
      problems.push(`${locale}/${file}: invalid value type at "${key}"`);
    }
    Object.assign(catalog, flat);
  }
  return { catalog, problems };
}

const enFiles = namespaceFiles("en-gb");
const en = loadCatalog("en-gb", enFiles);

describe("translation parity", () => {
  it("has an English source catalog", () => {
    expect(enFiles.length).toBeGreaterThan(0);
    expect(en.problems).toEqual([]);
    expect(findEmptyValues(en.catalog)).toEqual([]);
  });

  for (const locale of locales) {
    if (locale === "en-gb") continue;
    const files = namespaceFiles(locale);
    const target = loadCatalog(
      locale,
      files.filter((f) => enFiles.includes(f)),
    );

    describe(locale, () => {
      it("has no structural problems (duplicates, invalid types, empty strings)", () => {
        expect(target.problems).toEqual([]);
        expect(findEmptyValues(target.catalog)).toEqual([]);
      });

      it("has no extra keys or namespaces beyond the English source", () => {
        expect(files.filter((f) => !enFiles.includes(f))).toEqual([]);
        expect(findExtraKeys(en.catalog, target.catalog)).toEqual([]);
      });

      it("uses the exact ICU variables the English source defines", () => {
        expect(findIcuMismatches(en.catalog, target.catalog)).toEqual([]);
      });

      if (completeLocales.has(locale)) {
        it("is complete: full key parity with English", () => {
          expect(files).toEqual(enFiles);
          expect(findMissingKeys(en.catalog, target.catalog)).toEqual([]);
        });
      }
    });
  }
});

describe("English regional split (ADR-028)", () => {
  it("declares en-us a partial locale, not an incomplete translation", () => {
    // If en-us were ever moved into `complete`, ~1,800 identical strings would
    // have to be duplicated and kept in sync by hand. The partial declaration
    // is the whole point of the design.
    expect(partialLocales.has("en-us")).toBe(true);
    expect(completeLocales.has("en-us")).toBe(false);
  });

  it("keeps en-gb as the source catalog every locale falls back to", () => {
    expect(sourceLocale).toBe("en-gb");
    expect(completeLocales.has(sourceLocale)).toBe(false);
  });

  it("retires the bare 'en' locale so URLs are unambiguous", () => {
    expect(locales).not.toContain("en");
    expect(locales).toContain("en-gb");
    expect(locales).toContain("en-us");
  });

  it("overrides only what actually differs from en-gb", async () => {
    const overrides = await loadMessages("en-us");
    const source = await loadMessages("en-gb");
    // Inherited: a key en-us never restates still resolves.
    expect(overrides.common).toBeDefined();
    // Overridden: US spelling wins where it was restated.
    expect(JSON.stringify(overrides.shop)).toContain("Color");
    expect(JSON.stringify(source.shop)).toContain("Colour");
  });

  it("formats money and dates per region — the reason the split exists", () => {
    // A US supporter must never be shown "US$10.00" for their own currency.
    expect(formatMinorAmount(1000, "usd", "en-us")).toBe("$10.00");
    expect(formatMinorAmount(1000, "usd", "en-gb")).toBe("US$10.00");
    // Sterling is unambiguous in both.
    expect(formatMinorAmount(1000, "gbp", "en-gb")).toBe("£10.00");
    expect(formatMinorAmount(1000, "gbp", "en-us")).toBe("£10.00");
  });
});
