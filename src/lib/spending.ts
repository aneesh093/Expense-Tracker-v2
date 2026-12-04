import type { Account, Transaction } from '../types';
import { getLocalYYYYMMDD } from './mandateDates';

const SPENDING_TYPES = new Set<Account['type']>(['savings', 'cash', 'credit', 'online-wallet', 'other', 'loan']);

/** Everyday accounts: not investments ('Other' counts as an investment unless it's in the banking group). */
export const isSpendingAccount = (a: Account) =>
    SPENDING_TYPES.has(a.type) &&
    a.includeInNetWorth !== false &&
    (a.group ?? (a.type === 'other' ? 'investment' : 'banking')) === 'banking';

/** A refund is income marked as giving back money for a purchase; it lowers spending instead of being income. */
export const isRefund = (t: Transaction) => t.type === 'income' && !!t.isRefund;

/**
 * Money spent per local day (yyyy-mm-dd). Expenses count; refunds take away from that day's spending
 * (never below zero). Other income is not negative spending, so a salary or an investment payout
 * doesn't hide what was spent that day.
 */
export function spendByDay(transactions: Transaction[], accounts: Account[]): Map<string, number> {
    const included = new Set(accounts.filter(isSpendingAccount).map((a) => a.id));
    const days = new Map<string, number>();
    for (const t of transactions) {
        if (t.excludeFromBalance || !included.has(t.accountId)) continue;
        const sign = t.type === 'expense' ? 1 : isRefund(t) ? -1 : 0;
        if (!sign) continue;
        const day = getLocalYYYYMMDD(new Date(t.date));
        days.set(day, (days.get(day) ?? 0) + sign * t.amount);
    }
    for (const [day, amount] of days) if (amount < 0) days.set(day, 0);
    return days;
}
