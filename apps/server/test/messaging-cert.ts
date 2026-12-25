import { generateKeyPairSync, sign } from 'node:crypto';

/** A new self-signed certificate for localhost, only for the IMAP stub. Node can sign but not write certificates. */
const der = (tag: number, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts), n = body.length;
  return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body]);
};
const hex = (tag: number, value: string) => der(tag, Buffer.from(value, 'hex'));
const text = (tag: number, value: string) => der(tag, Buffer.from(value));

const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const algorithm = der(0x30, hex(0x06, '2a8648ce3d040302')); // ecdsa-with-SHA256
const name = der(0x30, der(0x31, der(0x30, hex(0x06, '550403'), text(0x0c, 'localhost'))));
const altName = der(0x30, hex(0x06, '551d11'), der(0x04, der(0x30, text(0x82, 'localhost'))));
const content = der(0x30,
  der(0xa0, hex(0x02, '02')), hex(0x02, '01'), algorithm, name,
  der(0x30, text(0x17, '200101000000Z'), text(0x18, '21260101000000Z')), name,
  pair.publicKey.export({ type: 'spki', format: 'der' }), der(0xa3, der(0x30, altName)));
const signature = der(0x03, Buffer.from([0]), sign('sha256', content, pair.privateKey));

export const key = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
export const cert = `-----BEGIN CERTIFICATE-----\n${der(0x30, content, algorithm, signature).toString('base64')}\n-----END CERTIFICATE-----\n`;
