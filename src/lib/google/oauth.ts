import { OAuth2Client } from 'google-auth-library';
import { env } from '../env';

/**
 * Per-person Google connection. Each family member connects their own account once;
 * the refresh token is stored encrypted in the system sheet (GoogleLink.refreshToken).
 *
 * Scopes, kept as narrow as the features allow (Google verification asks for least privilege):
 * - calendar.calendarlist.readonly: list the person's calendars so they can pick which to show;
 * - calendar.events: read events of the chosen calendars, add events, manage family events with guests;
 * - drive.file: only files this app creates, i.e. their task sheet.
 * calendar.events is "sensitive": keep the Google Cloud app "In production" (refresh tokens expire
 * after 7 days in Testing). Removing the "unverified app" screen needs Google's verification: docs/SETUP.md.
 */
export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive.file',
];

function redirectUri() {
  return `${env().APP_URL}/api/google/callback`;
}

export function oauthClient(): OAuth2Client {
  const e = env();
  if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET) throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set');
  return new OAuth2Client({ clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET, redirectUri: redirectUri() });
}

export function googleAuthUrl(state: string): string {
  return oauthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent', // always return a refresh token
    include_granted_scopes: true,
    scope: GOOGLE_SCOPES,
    state,
  });
}

export async function exchangeCode(code: string): Promise<{ refreshToken: string; email: string }> {
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) throw new Error('Google did not return a refresh token; remove the app at myaccount.google.com/permissions and connect again');
  if (!tokens.id_token) throw new Error('Google did not return an ID token');
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env().GOOGLE_CLIENT_ID });
  const payload = ticket.getPayload();
  if (!payload?.email || !payload.email_verified) throw new Error('Google account has no verified email');
  const email = payload.email;
  return { refreshToken: tokens.refresh_token, email };
}

/** An authenticated client acting as one family member (tokens refresh automatically). */
export function userClient(refreshToken: string): OAuth2Client {
  const client = oauthClient();
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}
