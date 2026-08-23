/**
 * Static British-English source catalog — the `sourceLocale` (ADR-028).
 *
 * Its shape drives the typed message keys and it is the guaranteed fallback for
 * every other locale, including en-us, which overrides only what differs.
 *
 * English is the source of truth: its shape drives the typed message keys
 * (see types.d.ts) and it is the guaranteed fallback for every other locale.
 * Add every new namespace file here — the import map below is the single
 * place that defines which namespaces exist.
 */
import admin from "@/messages/en-gb/admin.json";
import audiences from "@/messages/en-gb/audiences.json";
import auth from "@/messages/en-gb/auth.json";
import blog from "@/messages/en-gb/blog.json";
import common from "@/messages/en-gb/common.json";
import content from "@/messages/en-gb/content.json";
import dashboard from "@/messages/en-gb/dashboard.json";
import discover from "@/messages/en-gb/discover.json";
import emails from "@/messages/en-gb/emails.json";
import errors from "@/messages/en-gb/errors.json";
import faq from "@/messages/en-gb/faq.json";
import gifts from "@/messages/en-gb/gifts.json";
import home from "@/messages/en-gb/home.json";
import journey from "@/messages/en-gb/journey.json";
import legal from "@/messages/en-gb/legal.json";
import marketing from "@/messages/en-gb/marketing.json";
import meta from "@/messages/en-gb/meta.json";
import profilePage from "@/messages/en-gb/profilePage.json";
import settings from "@/messages/en-gb/settings.json";
import shop from "@/messages/en-gb/shop.json";

export const enMessages = {
  admin,
  audiences,
  auth,
  blog,
  common,
  content,
  dashboard,
  discover,
  emails,
  errors,
  faq,
  gifts,
  home,
  journey,
  legal,
  marketing,
  meta,
  profilePage,
  settings,
  shop,
};

export type Messages = typeof enMessages;

export const messageNamespaces = Object.keys(enMessages) as Array<
  keyof Messages
>;
