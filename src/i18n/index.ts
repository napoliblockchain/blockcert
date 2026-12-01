import { it } from './it'

/**
 * English source messages are the catalog keys (same model as Yii::t).
 * Placeholders use {name}. Output encoding is done by the JSX renderer.
 */
export const SUPPORTED_LOCALES = ['en', 'it'] as const
export type Locale = (typeof SUPPORTED_LOCALES)[number]

const CATALOGS: Record<Locale, Readonly<Record<string, string>>> = {
  en: {},
  it,
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value)
}

export function t(locale: Locale, message: string, params: Record<string, string | number> = {}): string {
  const template = CATALOGS[locale][message] ?? message
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match))
}

/** Translator bound to a locale, for views. */
export type T = (message: string, params?: Record<string, string | number>) => string

export function translator(locale: Locale): T {
  return (message, params) => t(locale, message, params)
}

/**
 * System document types are seeded with an English name and shown translated;
 * the user's own types are shown exactly as typed (never looked up in the catalog).
 */
export function documentTypeName(translate: T, type: { name: string; isSystem: boolean }): string {
  return type.isSystem ? translate(type.name) : type.name
}

/** A system type name in every supported language (reserved: users cannot reuse it). */
export function systemTypeNames(name: string): string[] {
  return [...new Set(SUPPORTED_LOCALES.map((locale) => t(locale, name)))]
}
