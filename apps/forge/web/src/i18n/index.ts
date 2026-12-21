import { en } from "./en-US";
import { zh } from "./zh-CN";
import type { Locale, Messages } from "./messages";

export type { Locale } from "./messages";

export const defaultLocale: Locale = "en";

export const supportedLocales = [
  { code: "en", label: "English" },
  { code: "zh", label: "中文" }
] as const;

export type LocaleStorage = Pick<Storage, "getItem" | "setItem">;

const localeStorageKey = "forge.locale";

const messages: Record<Locale, Messages> = { en, zh };

export function getMessages(locale: Locale) {
  return messages[locale] ?? messages[defaultLocale];
}

export function isLocale(value: string): value is Locale {
  return supportedLocales.some((locale) => locale.code === value);
}

export function readStoredLocale(storage: LocaleStorage | undefined): Locale {
  if (!storage) {
    return defaultLocale;
  }

  const value = storage.getItem(localeStorageKey);

  return value && isLocale(value) ? value : defaultLocale;
}

export function saveStoredLocale(storage: LocaleStorage | undefined, locale: Locale) {
  storage?.setItem(localeStorageKey, locale);
}
