import type { Account, Category, Transaction } from '../types';
import { isRefund, isSpendingAccount } from './spending';
import { round2 } from './ledger';

export interface BudgetLine {
    category: Category;
    spent: number;     // this month, all everyday accounts, after refunds
    cardSpent: number; // of which on credit cards
    limit?: number;
    cardLimit?: number;
    usedPct?: number;  // of the overall limit
    status: 'ok' | 'near' | 'over';
}

/**
 * Spending per expense category for one calendar month, against the limits set on the category.
 * Only categories with a limit are returned, most used first.
 */
export function monthBudgets(transactions: Transaction[], accounts: Account[], categories: Category[], month: Date): BudgetLine[] {
    const from = new Date(month.getFullYear(), month.getMonth(), 1);
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const totals = new Map<string, { spent: number; card: number }>();
    for (const t of transactions) {
        if (t.excludeFromBalance || (t.type !== 'expense' && !isRefund(t))) continue;
        const date = new Date(t.date);
        if (date < from || date >= to) continue;
        const account = byId.get(t.accountId);
        if (!account || !isSpendingAccount(account)) continue;
        const amount = t.type === 'expense' ? t.amount : -t.amount;
        const total = totals.get(t.category) ?? { spent: 0, card: 0 };
        total.spent += amount;
        if (account.type === 'credit') total.card += amount;
        totals.set(t.category, total);
    }
    return categories
        .filter((c) => c.type === 'expense' && ((c.limit ?? 0) > 0 || (c.ccLimit ?? 0) > 0))
        .map((category): BudgetLine => {
            const total = totals.get(category.name) ?? { spent: 0, card: 0 };
            const spent = Math.max(0, round2(total.spent));
            const cardSpent = Math.max(0, round2(total.card));
            const limit = category.limit || undefined;
            const cardLimit = category.ccLimit || undefined;
            const usedPct = limit ? (spent / limit) * 100 : cardLimit ? (cardSpent / cardLimit) * 100 : undefined;
            const over = (!!limit && spent > limit) || (!!cardLimit && cardSpent > cardLimit);
            return { category, spent, cardSpent, limit, cardLimit, usedPct, status: over ? 'over' : (usedPct ?? 0) >= 80 ? 'near' : 'ok' };
        })
        .sort((a, b) => (b.usedPct ?? 0) - (a.usedPct ?? 0));
}
