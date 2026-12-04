/**
 * App lock for this device. The passcode is stored only as a salted PBKDF2 hash (never the digits),
 * wrong attempts are rate-limited, and fingerprint / face unlock uses a passkey created on this device,
 * so the phone itself checks it. Note: a 4-digit code has only 10,000 options; this protects against
 * someone picking up the phone, not against someone who can copy the browser's storage.
 */

const HASH_KEY = 'finance-passcode-hash';
const LEGACY_KEY = 'finance-passcode'; // older versions stored the digits as plain text
const CREDENTIAL_KEY = 'finance-biometric-credential';
const FAILS_KEY = 'finance-lock-fails';
const AUTO_LOCK_KEY = 'finance-auto-lock-minutes';
const ITERATIONS = 150_000;

const toB64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function derive(code: string, salt: Uint8Array): Promise<string> {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS }, key, 256);
    return toB64(bits);
}

export const hasPasscode = () => !!localStorage.getItem(HASH_KEY) || !!localStorage.getItem(LEGACY_KEY);

export async function setPasscode(code: string | null) {
    localStorage.removeItem(LEGACY_KEY);
    localStorage.removeItem(FAILS_KEY);
    if (!code) {
        localStorage.removeItem(HASH_KEY);
        localStorage.removeItem(CREDENTIAL_KEY);
        return;
    }
    const salt = random(16);
    localStorage.setItem(HASH_KEY, `v1:${toB64(salt)}:${await derive(code, salt)}`);
}

/** Replace a plain-text passcode from an older version with its hash. */
export async function upgradeLegacyPasscode() {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy && !localStorage.getItem(HASH_KEY)) await setPasscode(legacy);
    else localStorage.removeItem(LEGACY_KEY);
}

// --- Wrong attempts: after 5, wait 30 s; each further miss doubles the wait (max 15 min) ---
type Fails = { count: number; until: number };
const readFails = (): Fails => {
    try {
        return { count: 0, until: 0, ...JSON.parse(localStorage.getItem(FAILS_KEY) ?? '{}') };
    } catch {
        return { count: 0, until: 0 };
    }
};
/** Milliseconds until another attempt is allowed (0 = now). */
export const lockoutRemaining = (now = Date.now()) => Math.max(0, readFails().until - now);

export async function verifyPasscode(code: string, now = Date.now()): Promise<boolean> {
    if (lockoutRemaining(now) > 0) return false;
    const legacy = localStorage.getItem(LEGACY_KEY);
    const stored = localStorage.getItem(HASH_KEY);
    let ok = false;
    if (stored) {
        const [, salt, hash] = stored.split(':');
        ok = (await derive(code, fromB64(salt))) === hash;
    } else if (legacy) {
        ok = legacy === code;
        if (ok) await setPasscode(code);
    }
    if (ok) {
        localStorage.removeItem(FAILS_KEY);
    } else {
        const count = readFails().count + 1;
        const wait = count >= 5 ? Math.min(15 * 60_000, 30_000 * 2 ** (count - 5)) : 0;
        localStorage.setItem(FAILS_KEY, JSON.stringify({ count, until: now + wait }));
    }
    return ok;
}

// --- Auto-lock after leaving the app ---
export const AUTO_LOCK_CHOICES = [
    { minutes: 0, label: 'Immediately' },
    { minutes: 1, label: 'After 1 minute' },
    { minutes: 5, label: 'After 5 minutes' },
    { minutes: -1, label: 'Only when reopened' },
];
export const getAutoLockMinutes = () => {
    const stored = Number(localStorage.getItem(AUTO_LOCK_KEY));
    return localStorage.getItem(AUTO_LOCK_KEY) !== null && AUTO_LOCK_CHOICES.some((c) => c.minutes === stored) ? stored : 1;
};
export const setAutoLockMinutes = (minutes: number) => localStorage.setItem(AUTO_LOCK_KEY, String(minutes));
/** Should the app lock on return, having been away since `hiddenAt`? */
export const shouldLockOnReturn = (hiddenAt: number, now: number, minutes: number) =>
    minutes >= 0 && now - hiddenAt >= minutes * 60_000;

// --- Fingerprint / face (a passkey stored on this device) ---
export const biometricsSupported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential;
export const hasBiometricCredential = () => !!localStorage.getItem(CREDENTIAL_KEY);

/** Create a passkey that needs the device's fingerprint / face / screen lock to use. */
export async function enableBiometrics(): Promise<void> {
    const credential = await navigator.credentials.create({
        publicKey: {
            rp: { name: 'Personal Finance' },
            user: { id: random(16), name: 'finance-app-lock', displayName: 'Finance app lock' },
            challenge: random(32),
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
            timeout: 60_000,
        },
    }) as PublicKeyCredential | null;
    if (!credential) throw new Error('No credential was created');
    localStorage.setItem(CREDENTIAL_KEY, toB64(credential.rawId));
}

export const disableBiometrics = () => localStorage.removeItem(CREDENTIAL_KEY);

/** True only if THIS device's passkey answered and the phone confirmed the person (user-verified flag). */
export async function verifyBiometrics(): Promise<boolean> {
    const id = localStorage.getItem(CREDENTIAL_KEY);
    if (!id) return false;
    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge: random(32),
            allowCredentials: [{ type: 'public-key', id: fromB64(id) }],
            userVerification: 'required',
            timeout: 60_000,
        },
    }) as PublicKeyCredential | null;
    if (!assertion || toB64(assertion.rawId) !== id) return false;
    const flags = new Uint8Array((assertion.response as AuthenticatorAssertionResponse).authenticatorData)[32];
    return (flags & 0x04) !== 0; // UV: the device verified the user
}
