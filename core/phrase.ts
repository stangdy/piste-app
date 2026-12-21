/**
 * A sentence for people to read, kept apart from its language: the English wording, with
 * {name} where a value goes. The app looks the wording up in the chosen language and fills it in.
 * A value that is itself a word or phrase is looked up too.
 */
export interface Phrase {
  text: string
  vars?: Record<string, string | number>
}

/** Fills in the values, for English or for tests. */
export const english = ({ text, vars = {} }: Phrase): string => text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`))

/** Marks English that is translated later, where it is shown, so the check for missing translations finds it. */
export const en = <T extends string>(english: T): T => english
