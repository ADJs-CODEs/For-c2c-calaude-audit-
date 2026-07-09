import { google } from 'googleapis';
import { createPrivateKey } from 'crypto';
import {
  GOOGLE_DRIVE_CLIENT_EMAIL,
  GOOGLE_DRIVE_PRIVATE_KEY,
} from './env';

/**
 * The PRIVATEKEY env value sometimes arrives with surrounding quotes and/or
 * a trailing comma (e.g. "-----BEGIN...-----\n",) depending on the .env loader.
 * Extract just the PEM block, then route through crypto.createPrivateKey so
 * Node.js / OpenSSL 3 gets a byte-perfect PKCS#8 PEM it will accept.
 */
function normalizePrivateKey(raw: string | undefined): string {
  if (!raw) return '';

  // Expand literal \n sequences and normalise line endings first
  const expanded = raw
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  // Extract just the PEM block — strips any surrounding quotes / commas
  const match = expanded.match(/(-----BEGIN [^-]+-----[\s\S]+?-----END [^-]+-----)/);
  const pem = match ? match[1].trim() : expanded.trim();

  try {
    const keyObject = createPrivateKey({ key: pem, format: 'pem' });
    return keyObject.export({ type: 'pkcs8', format: 'pem' }) as string;
  } catch {
    return pem;
  }
}

const normalizedKey = normalizePrivateKey(GOOGLE_DRIVE_PRIVATE_KEY);

/**
 * This configuration is to setup connection with Google Drive and authenticate access
 * @returns {Promise<google.auth.JWT>} A promise that resolves to an authenticated JWT object
 */
export async function authorize(subject: string = "clientemail@cvtocareer.com") {
  const auth = new google.auth.JWT({
    email: GOOGLE_DRIVE_CLIENT_EMAIL,
    key: normalizedKey,
    scopes: [
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/contacts',
    ],
    subject, // This is the magic line
  });

  await auth.authorize();
  return auth;
}
