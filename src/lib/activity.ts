import type { Account, Event, Transaction, TransactionType } from '../types';

export type ActivityPeriod = 'this-month' | 'last-month' | 'last-90' | 'all';
export interface ActivityFilter {
    search: string;
    type: 'all' | TransactionType | 'refund';
    accountId: string; // 'all' or an id (either side of a transfer)
    category: string;  // 'all' or a category name
    period: ActivityPeriod;
}
export const DEFAULT_ACTIVITY_FILTER: ActivityFilter = { search: '', type: 'all', accountId: 'all', category: 'all', period: 'this-month' };

const periodStart = (period: ActivityPeriod, now: Date): Date | null => {
    if (period === 'this-month') return new Date(now.getFullYear(), now.getMonth(), 1);
    if (period === 'last-month') return new Date(now.getFullYear(), now.getMonth() - 1, 1);
    if (period === 'last-90') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89);
    return null;
};
const periodEnd = (period: ActivityPeriod, now: Date): Date | null =>
    period === 'last-month' ? new Date(now.getFullYear(), now.getMonth(), 1) : null;

/**
 * Transactions matching the filters, newest first. The search looks at the note, category,
 * account names, event name and amount (e.g. "swiggy", "fuel", "hdfc", "250").
 */
export function filterActivity(transactions: Transaction[], accounts: Account[], events: Event[], f: ActivityFilter, now = new Date()): Transaction[] {
    const accountName = new Map(accounts.map((a) => [a.id, a.name.toLowerCase()]));
    const eventName = new Map(events.map((e) => [e.id, e.name.toLowerCase()]));
    const words = f.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const from = periodStart(f.period, now);
    const to = periodEnd(f.period, now);
    return transactions
        .filter((t) => {
            const date = new Date(t.date);
            if (from && date < from) return false;
            if (to && date >= to) return false;
            if (f.type === 'refund' ? !(t.type === 'income' && t.isRefund) : f.type !== 'all' && t.type !== f.type) return false;
            if (f.accountId !== 'all' && t.accountId !== f.accountId && t.toAccountId !== f.accountId) return false;
            if (f.category !== 'all' && t.category !== f.category) return false;
            if (!words.length) return true;
            const haystack = [
                t.note, t.category, accountName.get(t.accountId), t.toAccountId && accountName.get(t.toAccountId),
                t.eventId && eventName.get(t.eventId), String(t.amount),
            ].filter(Boolean).join(' ').toLowerCase();
            return words.every((w) => haystack.includes(w));
        })
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}
