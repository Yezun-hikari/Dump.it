/** A text, or [one, other] forms chosen by the parameter `n`. Placeholders: "{name}". */
export type Message = string | readonly [one: string, other: string];

type Same<T> = { [K in keyof T]: T[K] extends string ? string : readonly [string, string] };

/** German must have exactly the keys of English, with the same plural forms. */
export function define<const T extends Record<string, Message>>(en: T, de: Same<T>): { en: T; de: Same<T> } {
  return { en, de };
}
