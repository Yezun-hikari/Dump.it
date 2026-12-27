import { fileURLToPath } from 'node:url';

export type RegistrationMode = 'open' | 'invite' | 'closed';

export interface Config {
  port: number;
  dataDir: string;
  publicUrl: string | null; // without trailing slash
  registration: RegistrationMode;
  publicProjects: boolean;
  trustProxy: boolean;
  smtpUrl: string | null;
  mailFrom: string;
  /** Mailbox for tasks by mail and its address. Both or nothing. */
  imapUrl: string | null;
  mailAddress: string | null;
  /** Webhooks, push servers and calendars may be in the private network. */
  allowPrivateUrls: boolean;
  aiBaseUrl: string | null; // OpenAI-compatible, without trailing slash
  aiApiKey: string | null;
  aiModel: string | null;
  aiTranscribeModel: string | null;
  geocoderUrl: string | null; // Nominatim-compatible, without trailing slash
  githubClientId: string | null; // OAuth app with device flow
  /** Fixed, only tests change them. Without trailing slash. */
  githubUrl: string;
  githubApiUrl: string;
  webDist: string;
  maxUploadMb: number;
  /** CPU/memory cost of the password hash. Tests lower it. */
  scryptN: number;
  /** Requests per minute and address on the routes that check credentials. */
  authRateLimit: number;
  logLevel: string;
}

const bool = (value: string | undefined, fallback: boolean) => (value ? /^(1|true|yes|on)$/i.test(value) : fallback);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const registration = env.REGISTRATION || 'invite';
  if (!['open', 'invite', 'closed'].includes(registration)) throw new Error('REGISTRATION must be open, invite or closed');
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT is not a valid port');
  const maxUploadMb = Number(env.MAX_UPLOAD_MB || 100);
  // Above 4 GB a file would not fit into the ZIP of a backup.
  if (!(maxUploadMb > 0 && maxUploadMb < 4096)) throw new Error('MAX_UPLOAD_MB must be between 1 and 4095');
  const publicUrl = env.PUBLIC_URL ? new URL(env.PUBLIC_URL).href.replace(/\/+$/, '') : null;
  return {
    port,
    dataDir: env.DATA_DIR || '/data',
    publicUrl,
    registration: registration as RegistrationMode,
    publicProjects: bool(env.PUBLIC_PROJECTS, true),
    trustProxy: bool(env.TRUST_PROXY, false),
    smtpUrl: env.SMTP_URL || null,
    mailFrom: env.MAIL_FROM || 'Dump.it <dumpit@localhost>',
    imapUrl: env.IMAP_URL || null,
    mailAddress: env.MAIL_ADDRESS || null,
    allowPrivateUrls: bool(env.ALLOW_PRIVATE_URLS, false),
    aiBaseUrl: env.AI_BASE_URL ? new URL(env.AI_BASE_URL).href.replace(/\/+$/, '') : null,
    aiApiKey: env.AI_API_KEY || null,
    aiModel: env.AI_MODEL || null,
    aiTranscribeModel: env.AI_TRANSCRIBE_MODEL || null,
    geocoderUrl: env.GEOCODER_URL ? new URL(env.GEOCODER_URL).href.replace(/\/+$/, '') : null,
    githubClientId: env.GITHUB_CLIENT_ID || null,
    githubUrl: 'https://github.com',
    githubApiUrl: 'https://api.github.com',
    webDist: fileURLToPath(new URL('../../web/dist', import.meta.url)),
    maxUploadMb,
    scryptN: 2 ** 16,
    authRateLimit: 20,
    logLevel: env.LOG_LEVEL || 'info',
  };
}
