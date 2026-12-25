import { fold, type UserPublic } from '@dumpit/shared';

const ADDRESS = /^[^\s@<>]+@[^\s@<>]+$/;
/** Splits "Ann Bee, bob@example.org" into addresses. Names count when exactly one known person has them. */
export function parseInvitees(text: string, users: Pick<UserPublic, 'name' | 'email'>[]): { emails: string[]; unknown: string[] } {
  const emails = new Set<string>();
  const unknown: string[] = [];
  for (const part of text.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)) {
    const inner = /<([^<>]+)>$/.exec(part)?.[1]; // "Bob <bob@example.org>" from an address book
    const words = inner ? [inner] : part.split(/\s+/);
    if (words.every((w) => ADDRESS.test(w))) { for (const w of words) emails.add(w.toLowerCase()); continue; }
    const named = users.filter((u) => fold(u.name) === fold(part));
    if (named.length === 1) emails.add(named[0]!.email.toLowerCase());
    else unknown.push(part);
  }
  return { emails: [...emails], unknown };
}
