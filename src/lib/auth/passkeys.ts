import 'server-only';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { env } from '../env';
import type { Repo, User } from '../system/repo';

/**
 * Apple passkeys (WebAuthn) via SimpleWebAuthn. Passkeys are discoverable ("resident") credentials,
 * so login needs no username: the device offers the family member's passkey.
 * Only public keys are stored (encrypted, in the system sheet's passkeys tab).
 */
const RP_NAME = 'Family Scheduler';

const b64url = {
  encode: (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url'),
  decode: (s: string) => new Uint8Array(Buffer.from(s, 'base64url')),
};

export async function registrationOptions(repo: Repo, user: User) {
  const existing = await repo.listPasskeys(user.id);
  return generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: env().RP_ID,
    userName: user.name,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
}

export async function verifyRegistration(repo: Repo, user: User, response: RegistrationResponseJSON, expectedChallenge: string) {
  const e = env();
  const result = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: e.APP_URL, expectedRPID: e.RP_ID });
  if (!result.verified) throw new Error('Passkey registration could not be verified');
  const { credential } = result.registrationInfo;
  await repo.addPasskey({
    credentialId: credential.id,
    userId: user.id,
    publicKey: b64url.encode(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? response.response.transports,
  });
}

export function authenticationOptions() {
  return generateAuthenticationOptions({ rpID: env().RP_ID, userVerification: 'preferred' });
}

/** Returns the signed-in user's id. */
export async function verifyAuthentication(repo: Repo, response: AuthenticationResponseJSON, expectedChallenge: string): Promise<string> {
  const e = env();
  const passkey = await repo.getPasskey(response.id);
  if (!passkey) throw new Error('Unknown passkey');
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: e.APP_URL,
    expectedRPID: e.RP_ID,
    credential: { id: passkey.credentialId, publicKey: b64url.decode(passkey.publicKey), counter: passkey.counter, transports: passkey.transports },
  });
  if (!result.verified) throw new Error('Passkey could not be verified');
  await repo.updatePasskeyCounter(passkey.credentialId, result.authenticationInfo.newCounter);
  return passkey.userId;
}
