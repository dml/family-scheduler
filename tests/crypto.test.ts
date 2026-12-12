import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cellKeyVersion, decryptCell, encryptCell, parseKeyRing } from '@/lib/crypto/cells';

const k1 = randomBytes(32).toString('base64');
const k2 = randomBytes(32).toString('base64');

describe('system sheet cell encryption', () => {
  it('round-trips a record and hides the plaintext', () => {
    const ring = parseKeyRing(k1, 1);
    const cell = encryptCell(ring, 'users', { name: 'Jegor', role: 'kid' });
    expect(cell).not.toContain('Jegor');
    expect(decryptCell(ring, 'users', cell)).toEqual({ name: 'Jegor', role: 'kid' });
  });

  it('uses a fresh IV for every write', () => {
    const ring = parseKeyRing(k1, 1);
    expect(encryptCell(ring, 'users', { a: 1 })).not.toEqual(encryptCell(ring, 'users', { a: 1 }));
  });

  it('refuses a row copied into another tab', () => {
    const ring = parseKeyRing(k1, 1);
    const cell = encryptCell(ring, 'users', { role: 'admin' });
    expect(() => decryptCell(ring, 'points', cell)).toThrow();
  });

  it('detects a tampered cell', () => {
    const ring = parseKeyRing(k1, 1);
    const buf = Buffer.from(encryptCell(ring, 'points', { delta: 2 }), 'base64');
    buf[buf.length - 1] ^= 0x01;
    expect(() => decryptCell(ring, 'points', buf.toString('base64'))).toThrow();
  });

  it('reads old-key cells during rotation and writes with the new key', () => {
    const old = parseKeyRing(k1, 1);
    const cell = encryptCell(old, 'config', { key: 'x' });
    const rotated = parseKeyRing(k2, 2, `1:${k1}`);
    expect(decryptCell(rotated, 'config', cell)).toEqual({ key: 'x' });
    expect(cellKeyVersion(encryptCell(rotated, 'config', { key: 'x' }))).toBe(2);
    expect(() => decryptCell(parseKeyRing(k2, 2), 'config', cell)).toThrow(/version 1/);
  });

  it('rejects keys of the wrong length', () => {
    expect(() => parseKeyRing(randomBytes(16).toString('base64'), 1)).toThrow(/32 bytes/);
  });
});
