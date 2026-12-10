import type { Transaction, TransactionType } from '../types';

/** Most recently used account and category ids for a transaction type, newest first, no repeats. */
export function recentChoices(transactions: Transaction[], type: TransactionType, limit = 4) {
    const sorted = transactions
        .filter((t) => t.type === type)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const accountIds: string[] = [];
    const categoryNames: string[] = [];
    for (const t of sorted) {
        if (accountIds.length < limit && !accountIds.includes(t.accountId)) accountIds.push(t.accountId);
        if (type !== 'transfer' && categoryNames.length < limit + 2 && !categoryNames.includes(t.category)) categoryNames.push(t.category);
        if (accountIds.length >= limit && categoryNames.length >= limit + 2) break;
    }
    return { accountIds, categoryNames };
}

/**
 * Where the floating "+" button leads from a screen, or null where it isn't shown
 * (forms, settings, and Home, which has its own + button). Opens pre-filled for the
 * account or event being viewed.
 */
export function addButtonTarget(pathname: string): string | null {
    const account = pathname.match(/^\/accounts\/([^/]+)$/);
    if (account && account[1] !== 'values') return `/add?accountId=${encodeURIComponent(account[1])}`;
    const event = pathname.match(/^\/events\/([^/]+)$/);
    if (event && event[1] !== 'new') return `/add?eventId=${encodeURIComponent(event[1])}`;
    if (['/activity', '/budgets', '/accounts', '/events', '/reports', '/reports/transactions', '/categories', '/mandates'].includes(pathname)) return '/add';
    return null;
}
