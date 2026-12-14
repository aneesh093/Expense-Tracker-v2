import type { Account, Transaction } from '../types';

/**
 * "Mark bill as paid": a transfer from a bank account into the card, counted as a bill payment.
 * A manual payment (paid from somewhere the app doesn't track, or already recorded elsewhere)
 * clears the bill and lowers what the card owes, but leaves the "from" account's balance alone.
 */

/** Accounts a card bill can be paid from: everyday money accounts, not cards, loans or investments. */
const NOT_PAY_FROM: Account['type'][] = ['credit', 'loan', 'stock', 'mutual-fund', 'land', 'insurance', 'fixed-deposit'];
export const payFromAccounts = (accounts: Account[]) =>
    accounts
        .filter((a) => !NOT_PAY_FROM.includes(a.type) && a.group !== 'investment')
        .sort((a, b) => Number(!!b.isPrimary) - Number(!!a.isPrimary) || a.name.localeCompare(b.name));

/** The account this card's bill was last paid from, else the primary (or first) account. */
export function defaultPayFrom(cardId: string, accounts: Account[], transactions: Transaction[]): string | undefined {
    const choices = payFromAccounts(accounts);
    const ids = new Set(choices.map((a) => a.id));
    const last = transactions
        .filter((t) => t.type === 'transfer' && t.toAccountId === cardId && t.isBillPayment !== false && ids.has(t.accountId))
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
    return last?.accountId ?? choices[0]?.id;
}

/** The date of a payment made on `day` (yyyy-MM-dd): now if it's today, else midday that day. */
export function paymentDate(day: string, now = new Date()): string {
    const [y, m, d] = day.split('-').map(Number);
    const sameDay = now.getFullYear() === y && now.getMonth() === m - 1 && now.getDate() === d;
    return (sameDay ? now : new Date(y, m - 1, d, 12)).toISOString();
}

export function billPaymentTransaction(opts: {
    id: string; card: Account; fromAccountId: string; amount: number; day: string; manual: boolean; now?: Date;
}): Transaction {
    return {
        id: opts.id,
        type: 'transfer',
        accountId: opts.fromAccountId,
        toAccountId: opts.card.id,
        amount: Math.round(opts.amount * 100) / 100,
        category: 'Transfer',
        note: `${opts.card.name} bill`,
        date: paymentDate(opts.day, opts.now),
        isBillPayment: true,
        paidOutsideApp: opts.manual ? true : undefined,
    };
}
