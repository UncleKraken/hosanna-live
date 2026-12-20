/**
 * Pairing and device tokens (design doc section 10, decision 10).
 *
 * The host shows a QR code and a 6-digit PIN. A device that presents the PIN
 * gets a long random token with a role; only the token's SHA-256 hash is
 * stored. Pairing attempts are rate limited per address and the PIN rotates
 * after repeated failures, so nobody on a guest network can guess it.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Role } from '@hosanna/core';
import type { Library } from './db.js';

export interface Principal {
  role: Role;
  deviceId?: string;
  name: string;
}

const ROLES: Role[] = ['admin', 'operator', 'editor', 'stage', 'viewer'];
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS_PER_WINDOW = 5;
const ROTATE_AFTER_FAILURES = 10;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export class Auth {
  private pin = newPin();
  private failures = 0;
  private attempts = new Map<string, number[]>();
  /** Tokens that exist only in memory: the host's own operator window. */
  private sessionTokens = new Map<string, Principal>();

  constructor(private library: Library) {}

  get currentPin(): string {
    return this.pin;
  }

  rotatePin(): string {
    this.pin = newPin();
    this.failures = 0;
    return this.pin;
  }

  /** A token for the host's own window; valid until the app quits. */
  createSessionToken(role: Role, name: string): string {
    const token = newToken();
    this.sessionTokens.set(hashToken(token), { role, name });
    return token;
  }

  resolve(token: string | undefined | null): Principal | null {
    if (!token || token.length > 200) return null;
    const hash = hashToken(token);
    const session = this.sessionTokens.get(hash);
    if (session) return session;
    const device = this.library.findDeviceByTokenHash(hash);
    if (!device || !ROLES.includes(device.role as Role)) return null;
    this.library.touchDevice(device.id);
    return { role: device.role as Role, deviceId: device.id, name: device.name };
  }

  /**
   * Exchange the PIN for a device token.
   * Returns null on a wrong PIN, 'rate-limited' when the address tried too often.
   */
  pair(pin: string, deviceName: string, address: string, role: Role = 'operator'): { token: string; role: Role; deviceId: string } | null | 'rate-limited' {
    const now = Date.now();
    const recent = (this.attempts.get(address) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_ATTEMPTS_PER_WINDOW) return 'rate-limited';
    recent.push(now);
    this.attempts.set(address, recent);

    const a = Buffer.from(String(pin).padEnd(6).slice(0, 6));
    const b = Buffer.from(this.pin);
    if (!timingSafeEqual(a, b)) {
      this.failures++;
      if (this.failures >= ROTATE_AFTER_FAILURES) this.rotatePin();
      return null;
    }
    this.attempts.delete(address);
    const token = newToken();
    const safeRole = role === 'admin' ? 'operator' : ROLES.includes(role) ? role : 'operator';
    const device = this.library.addDevice(deviceName.trim() || 'Device', safeRole, hashToken(token));
    return { token, role: safeRole, deviceId: device.id };
  }
}

function newPin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}
