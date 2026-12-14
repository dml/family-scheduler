import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LoginError, resolveLogin } from '@/lib/auth/googleLogin';
import { parseKeyRing } from '@/lib/crypto/cells';
import { Repo, type User } from '@/lib/system/repo';
import { MemoryRowStore } from '@/lib/system/rowStore';
import { SystemStore } from '@/lib/system/store';

let repo: Repo;
let dima: User;
let ania: User;

beforeEach(async () => {
  repo = new Repo(new SystemStore(new MemoryRowStore(), parseKeyRing(randomBytes(32).toString('base64'), 1), 0));
  dima = await repo.createUser({ name: 'Dima', role: 'admin', status: 'active' });
  ania = await repo.createUser({ name: 'Ania', role: 'kid' });
  await repo.upsertGoogleLink(dima.id, { googleEmail: 'dima@gmail.com', refreshToken: 'rt' });
});

describe('Google login', () => {
  it('signs a known Google account in as its owner (email case ignored)', async () => {
    expect((await resolveLogin(repo, { email: 'Dima@Gmail.com' })).id).toBe(dima.id);
  });

  it('refuses unknown accounts, and placeholder links without a Google token', async () => {
    await repo.upsertGoogleLink(ania.id, { googleEmail: 'ania@example.local' });
    await expect(resolveLogin(repo, { email: 'stranger@gmail.com' })).rejects.toThrow(LoginError);
    await expect(resolveLogin(repo, { email: 'ania@example.local' })).rejects.toThrow(LoginError);
  });

  it('binds a new account through a one-time invite and activates the person', async () => {
    const code = await repo.createInvite(ania.id);
    const user = await resolveLogin(repo, { email: 'ania@gmail.com', inviteCode: code });
    expect(user).toMatchObject({ id: ania.id, status: 'active' });
    await expect(resolveLogin(repo, { email: 'other@gmail.com', inviteCode: code })).rejects.toThrow(/not valid/);
  });

  it('allows first-admin setup only while no active admin exists', async () => {
    await expect(resolveLogin(repo, { email: 'toma@gmail.com', setupName: 'Toma' })).rejects.toThrow(/already exists/);
    await repo.updateUser(dima.id, { status: 'invited' });
    expect(await resolveLogin(repo, { email: 'toma@gmail.com', setupName: 'Toma' })).toMatchObject({ name: 'Toma', role: 'admin', status: 'active' });
  });

  it('does not let a signed-in person take over another member’s Google account', async () => {
    await expect(resolveLogin(repo, { email: 'dima@gmail.com', signedInUserId: ania.id })).rejects.toThrow(/another family member/);
    expect((await resolveLogin(repo, { email: 'ania@gmail.com', signedInUserId: ania.id })).id).toBe(ania.id);
  });

  it('keeps a deactivated member out even with a known account', async () => {
    await repo.updateUser(dima.id, { status: 'invited' });
    await expect(resolveLogin(repo, { email: 'dima@gmail.com' })).rejects.toThrow(/not active/);
  });
});
