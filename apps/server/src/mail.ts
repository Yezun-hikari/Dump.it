import nodemailer from 'nodemailer';
import type { Lang } from '@dumpit/shared';
import type { AppContext } from './context.ts';

export interface Mail { to: string; subject: string; text: string }

/** PUBLIC_URL is required too: a link built from the Host header of a request could lead to an attacker's server. */
export const mailEnabled = ({ config }: AppContext) => Boolean(config.smtpUrl && config.publicUrl);

/** Object, so that tests can replace it. */
export const transportFactory = { create: (url: string) => nodemailer.createTransport(url) };
const transports = new Map<string, ReturnType<typeof transportFactory.create>>();

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Only links to this server become clickable, everything else may come from other people. */
export function toHtml(text: string, publicUrl: string): string {
  const link = (word: string) => (word.startsWith(`${publicUrl}/`) ? `<a href="${escapeHtml(word)}">${escapeHtml(word)}</a>` : escapeHtml(word));
  const paragraphs = text.trim().split(/\n{2,}/).map((p) => `<p>${p.split('\n').map((line) => line.split(/(\s+)/).map(link).join('')).join('<br>')}</p>`);
  return `<!doctype html><html><body style="font-family:sans-serif;font-size:15px;line-height:1.5">${paragraphs.join('')}</body></html>`;
}

/** Never throws. Returns false if the mail was not handed over, also when SMTP is not configured. */
export async function sendMail(app: AppContext, mail: Mail): Promise<boolean> {
  if (!mailEnabled(app)) return false;
  const url = app.config.smtpUrl!;
  try {
    let transport = transports.get(url);
    if (!transport) transports.set(url, (transport = transportFactory.create(url)));
    // Auto-Submitted keeps auto-responders quiet and lets the inbound side recognise our own mails.
    await transport.sendMail({ from: app.config.mailFrom, ...mail, html: toHtml(mail.text, app.config.publicUrl!), headers: { 'Auto-Submitted': 'auto-generated' } });
    return true;
  } catch (error) {
    app.log.error(error, 'Mail could not be sent');
    return false;
  }
}

/** Names come from other users: no line breaks, limited length. */
export const clean = (text: string) => text.replace(/\s+/g, ' ').slice(0, 120);

type Text = Omit<Mail, 'to'>;
export const texts = {
  invitation: (lang: Lang, inviter: string, target: string, link: string): Text =>
    lang === 'de'
      ? { subject: `${clean(inviter)} lädt dich zu „${clean(target)}“ ein`, text: `${clean(inviter)} möchte in Dump.it mit dir an „${clean(target)}“ arbeiten.\n\nEinladung öffnen:\n${link}\n` }
      : { subject: `${clean(inviter)} invites you to "${clean(target)}"`, text: `${clean(inviter)} would like to work with you on "${clean(target)}" in Dump.it.\n\nOpen the invitation:\n${link}\n` },
  reset: (lang: Lang, link: string): Text =>
    lang === 'de'
      ? { subject: 'Neues Passwort für Dump.it', text: `Mit diesem Link legst du ein neues Passwort fest. Er gilt eine Stunde:\n${link}\n\nWenn du das nicht angefordert hast, ignoriere diese Nachricht.\n` }
      : { subject: 'New password for Dump.it', text: `Use this link to set a new password. It is valid for one hour:\n${link}\n\nIf you did not ask for this, ignore this message.\n` },
  confirmEmail: (lang: Lang, link: string): Text =>
    lang === 'de'
      ? { subject: 'E-Mail-Adresse bestätigen', text: `Bitte bestätige diese Adresse für dein Dump.it-Konto. Der Link gilt 24 Stunden:\n${link}\n` }
      : { subject: 'Confirm your email address', text: `Please confirm this address for your Dump.it account. The link is valid for 24 hours:\n${link}\n` },
};
