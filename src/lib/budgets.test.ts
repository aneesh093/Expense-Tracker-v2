import { describe, it, expect } from 'vitest';
import { categoryComparison, monthBudgets } from './budgets';
import type { Account, Category, Transaction } from '../types';

const accounts = [{ id: 'bank', name: 'Bank', type: 'savings', balance: 0, color: '#000' }] as Account[];
const categories = [
    { id: 'food', name: 'Food', type: 'expense', limit: 5000 },
    { id: 'fuel', name: 'Fuel', type: 'expense' },
    { id: 'gift', name: 'Gifts', type: 'expense' },
    { id: 'pay', name: 'Salary', type: 'income' },
] as Category[];
let n = 0;
const t = (category: string, amount: number, m: number, extra: Partial<Transaction> = {}) =>
    ({ id: `t${++n}`, type: 'expense', accountId: 'bank', amount, category, date: new Date(2026, m, 10, 10).toISOString(), ...extra }) as Transaction;
const dec = new Date(2026, 11, 15);

const txs = [
    t('Food', 1200, 11), t('Food', 1000, 10),
    t('Fuel', 500, 11), t('Fuel', 1000, 10),
    t('Food', 200, 11, { type: 'income', isRefund: true }), // refund lowers Food
    t('Salary', 90000, 11, { type: 'income' }),
];

describe('categoryComparison', () => {
    it('gives every expense category spent on in either month, this month first', () => {
        expect(categoryComparison(txs, accounts, categories, dec).map((c) => [c.category.name, c.thisMonth, c.lastMonth])).toEqual([
            ['Food', 1000, 1000],
            ['Fuel', 500, 1000],
        ]);
    });
    it('January compares with December of the year before', () => {
        const jan = [t('Fuel', 300, 0), { ...t('Fuel', 700, 11), date: new Date(2025, 11, 5).toISOString() }];
        expect(categoryComparison(jan, accounts, categories, new Date(2026, 0, 20))[0]).toMatchObject({ thisMonth: 300, lastMonth: 700 });
    });
});

describe('monthBudgets', () => {
    it('adds last month to each budget line', () => {
        expect(monthBudgets(txs, accounts, categories, dec)).toEqual([expect.objectContaining({ spent: 1000, lastMonthSpent: 1000 })]);
    });
});
