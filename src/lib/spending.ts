import type { Account, Transaction } from '../types';
import { getLocalYYYYMMDD } from './mandateDates';

const SPENDING_TYPES = new Set<Account['type']>(['savings', 'cash', 'credit', 'online-wallet', 'other', 'loan']);

/** Everyday accounts: not investments ('Other' counts as an investment unless it's in the banking group). */
const isSpendingAccount = (a: Account) =>
    SPENDING_TYPES.has(a.type) &&
    a.includeInNetWorth !== false &&
    (a.group ?? (a.type === 'other' ? 'investment' : 'banking')) === 'banking';

/**
 * Money spent per local day (yyyy-mm-dd). Only expenses count: income is not negative spending,
 * so a salary or an investment payout doesn't hide what was spent that day.
 */
export function spendByDay(transactions: Transaction[], accounts: Account[]): Map<string, number> {
    const included = new Set(accounts.filter(isSpendingAccount).map((a) => a.id));
    const days = new Map<string, number>();
    for (const t of transactions) {
        if (t.type !== 'expense' || t.excludeFromBalance || !included.has(t.accountId)) continue;
        const day = getLocalYYYYMMDD(new Date(t.date));
        days.set(day, (days.get(day) ?? 0) + t.amount);
    }
    return days;
}
