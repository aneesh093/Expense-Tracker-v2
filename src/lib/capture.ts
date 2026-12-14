import type { Account, Category, Transaction } from '../types';
import type { ParsedMessage } from './messageParse';

/**
 * Payments read from bank SMS, UPI app notifications or shared text wait in a "To review" list.
 * Nothing becomes a transaction until it's confirmed there.
 */
export type CaptureSource = 'sms' | 'notification' | 'email' | 'share' | 'paste';

export interface CapturedMessage {
    id: string;
    text: string;
    source: CaptureSource;
    receivedAt: string;
    parsed: ParsedMessage;
    status: 'new' | 'added' | 'dismissed';
    transactionId?: string;
}

/** What was learned from earlier reviews: message account key -> account, payee -> category. */
export interface CaptureRules { accounts: Record<string, string>; categories: Record<string, string> }
export const CAPTURE_ACCOUNTS_KEY = 'capture-account-map';
export const CAPTURE_CATEGORIES_KEY = 'capture-category-map';

const SOURCES: CaptureSource[] = ['sms', 'notification', 'email', 'share', 'paste'];

/**
 * Text handed to /capture. Automations use the part after "#" (never sent to any server):
 * `#src=sms&text=<message>`, with text last so the message may contain "&" or "#".
 * The Android share sheet uses `?title=..&text=..`, which the app reads from its offline copy.
 */
export function readCaptureLink(search: string, hash: string): { text: string; source: CaptureSource } | null {
    const h = hash.replace(/^#/, '');
    const at = h.indexOf('text=');
    if (at >= 0) {
        const raw = h.slice(at + 5);
        let text = raw;
        try { text = decodeURIComponent(raw); } catch { /* keep as is */ }
        const src = h.slice(0, at).match(/(?:^|&)src=([a-z]+)/)?.[1] as CaptureSource | undefined;
        return text.trim() ? { text: text.trim(), source: src && SOURCES.includes(src) ? src : 'sms' } : null;
    }
    const q = new URLSearchParams(search);
    const text = [q.get('title'), q.get('text')].filter(Boolean).join(' ').trim();
    return text ? { text, source: 'share' } : null;
}

const MERGE_WINDOW = 15 * 60 * 1000;
const when = (c: Pick<CapturedMessage, 'parsed' | 'receivedAt'>) => new Date(c.parsed.date ?? c.receivedAt).getTime();

/** Same payment told twice (e.g. the bank SMS and the GPay notification)? */
export function samePayment(a: CapturedMessage, p: ParsedMessage, receivedAt: string): boolean {
    if (a.parsed.ref && p.ref) return a.parsed.ref === p.ref;
    if (a.parsed.amount !== p.amount || a.parsed.kind !== p.kind) return false;
    if (a.parsed.digits && p.digits && a.parsed.digits !== p.digits) return false;
    return Math.abs(when(a) - when({ parsed: p, receivedAt })) <= MERGE_WINDOW;
}

export type CaptureDecision =
    | { action: 'add' }
    | { action: 'merge'; into: CapturedMessage }
    | { action: 'duplicate'; of: CapturedMessage };

export function decideCapture(recent: CapturedMessage[], text: string, parsed: ParsedMessage, receivedAt: string): CaptureDecision {
    const exact = recent.find((c) => c.text.split('\n\n').includes(text)); // joined messages are kept one after another
    if (exact) return { action: 'duplicate', of: exact };
    const match = recent.find((c) => samePayment(c, parsed, receivedAt));
    if (!match) return { action: 'add' };
    return match.status === 'new' ? { action: 'merge', into: match } : { action: 'duplicate', of: match };
}

/** Combine two messages about one payment: keep what the first said, fill in what it didn't. */
export function mergeParsed(a: ParsedMessage, b: ParsedMessage): ParsedMessage {
    const bankSide = a.via !== 'app' ? a : b;
    return {
        ...b,
        ...a,
        digits: a.digits ?? b.digits,
        via: bankSide.via,
        party: a.via === 'app' ? a.party ?? b.party : b.via === 'app' ? b.party ?? a.party : a.party ?? b.party, // apps name the shop better
        date: a.date ?? b.date,
        ref: a.ref ?? b.ref,
        bank: a.bank ?? b.bank,
    };
}

export const accountKey = (p: ParsedMessage) => (p.digits ? `${p.bank ?? ''}:${p.digits}` : 'app');
export const partyKey = (party?: string) => (party ?? '').toLowerCase().replace(/[^a-z0-9@]+/g, ' ').trim();

const BANK_WORDS: Record<string, RegExp> = { BOB: /\bbob\b|baroda/i };
const fitsVia = (a: Account, via: ParsedMessage['via']) =>
    via === 'card' ? a.type === 'credit' : via === 'account' ? a.type !== 'credit' && a.type !== 'loan' : true;

/** The account a message most likely belongs to, or undefined to let the person choose. */
export function suggestAccount(p: ParsedMessage, accounts: Account[], rules: CaptureRules): string | undefined {
    const exists = (id?: string) => (id && accounts.some((a) => a.id === id) ? id : undefined);
    const learned = exists(rules.accounts[accountKey(p)]) ?? (p.digits ? exists(rules.accounts[`:${p.digits}`]) : undefined);
    if (learned) return learned;
    const only = (list: Account[]) => (list.length === 1 ? list[0].id : undefined);
    if (p.digits) {
        const byDigits = only(accounts.filter((a) => fitsVia(a, p.via) && a.name.includes(p.digits!)));
        if (byDigits) return byDigits;
    }
    if (p.bank && p.via !== 'app') {
        const word = BANK_WORDS[p.bank] ?? new RegExp(`\\b${p.bank}\\b`, 'i');
        const byBank = only(accounts.filter((a) => fitsVia(a, p.via) && word.test(a.name)));
        if (byBank) return byBank;
    }
    if (p.via === 'app') return accounts.find((a) => a.isPrimary)?.id;
    return undefined;
}

export function suggestCategory(p: ParsedMessage, categories: Category[], rules: CaptureRules): string | undefined {
    const ofKind = categories.filter((c) => c.type === p.kind);
    const learned = rules.categories[`${p.kind}:${partyKey(p.party)}`];
    if (learned && ofKind.some((c) => c.name === learned)) return learned;
    return (ofKind.find((c) => /^other|^misc/i.test(c.name)) ?? ofKind[0])?.name;
}

/** An entry already in the app that looks like this payment (same amount and direction, within a day). */
export function findRecorded(p: ParsedMessage, at: string, transactions: Transaction[], accountId?: string): Transaction | undefined {
    const t0 = new Date(at).getTime();
    return transactions.find((t) => {
        if (Math.abs(t.amount - p.amount) > 0.005) return false;
        if (Math.abs(new Date(t.date).getTime() - t0) > 24 * 60 * 60 * 1000) return false;
        const out = t.type === 'expense' || t.type === 'transfer';
        if (p.kind === 'expense' ? !out : t.type !== 'income' && !(t.type === 'transfer' && t.toAccountId === accountId)) return false;
        if (!accountId) return true;
        return p.kind === 'expense' ? t.accountId === accountId : t.accountId === accountId || t.toAccountId === accountId;
    });
}

/** When the payment happened: the message's own date, else when it arrived. */
export const capturedDate = (c: CapturedMessage) => c.parsed.date ?? c.receivedAt;

export function readRules(rows: { id: string; value: string }[]): CaptureRules {
    const read = (id: string) => {
        try { return JSON.parse(rows.find((r) => r.id === id)?.value ?? '{}') ?? {}; } catch { return {}; }
    };
    return { accounts: read(CAPTURE_ACCOUNTS_KEY), categories: read(CAPTURE_CATEGORIES_KEY) };
}
