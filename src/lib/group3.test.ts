import { describe, it, expect } from 'vitest';
import { spendByDay } from './spending';
import { monthBudgets } from './budgets';
import { currentDueDate, cardsDueSoon } from './cardDue';
import { filterActivity, DEFAULT_ACTIVITY_FILTER } from './activity';
import type { Account, Category, Event, Transaction } from '../types';

const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({ id, name: id, type, balance: 0, color: 'x', ...extra });
const accounts = [acc('bank', 'savings'), acc('card', 'credit', { creditCardDetails: { statementDate: 20, dueDate: 5 } }), acc('inv', 'stock')];
let n = 0;
const tx = (accountId: string, amount: number, category: string, day: number, extra: Partial<Transaction> = {}): Transaction =>
    ({ id: `t${++n}`, accountId, amount, category, type: 'expense', date: new Date(2026, 11, day, 12).toISOString(), ...extra });

describe('refunds', () => {
    it('reduce that day\'s spending, never below zero', () => {
        const days = spendByDay([tx('bank', 500, 'Shopping', 3), tx('bank', 200, 'Shopping', 3, { type: 'income', isRefund: true }), tx('bank', 900, 'Shopping', 4, { type: 'income', isRefund: true })], accounts);
        expect(days.get('2026-12-03')).toBe(300);
        expect(days.get('2026-12-04')).toBe(0);
    });
    it('ordinary income still does not count', () => {
        expect(spendByDay([tx('bank', 500, 'Food', 3), tx('bank', 400, 'Salary', 3, { type: 'income' })], accounts).get('2026-12-03')).toBe(500);
    });
});

describe('monthBudgets', () => {
    const categories: Category[] = [
        { id: 'f', name: 'Food', type: 'expense', icon: '', color: '', limit: 1000 },
        { id: 's', name: 'Shopping', type: 'expense', icon: '', color: '', limit: 2000, ccLimit: 500 },
        { id: 'r', name: 'Rent', type: 'expense', icon: '', color: '' },
    ];
    const month = new Date(2026, 11, 15);
    const lines = monthBudgets([
        tx('bank', 850, 'Food', 2), tx('card', 600, 'Shopping', 3), tx('card', 100, 'Shopping', 4, { type: 'income', isRefund: true }),
        tx('bank', 400, 'Food', 2, { excludeFromBalance: true }), tx('inv', 999, 'Food', 2), tx('bank', 999, 'Food', 2, { date: new Date(2026, 10, 30).toISOString() }),
    ], accounts, categories, month);

    it('lists only categories with a limit, fullest first', () => {
        expect(lines.map((l) => l.category.name)).toEqual(['Food', 'Shopping']);
    });
    it('counts this month\'s everyday spending after refunds', () => {
        expect(lines[0]).toMatchObject({ spent: 850, status: 'near' });
        expect(lines[1]).toMatchObject({ spent: 500, cardSpent: 500, status: 'ok' });
    });
    it('flags going over the card limit', () => {
        const over = monthBudgets([tx('card', 501, 'Shopping', 3)], accounts, categories, month).find((l) => l.category.name === 'Shopping');
        expect(over?.status).toBe('over');
    });
});

describe('card due dates', () => {
    it('follows the last statement', () => {
        const fmt = (d: Date) => d.toDateString();
        expect(fmt(currentDueDate(20, 5, new Date(2026, 11, 2)))).toBe(fmt(new Date(2026, 11, 5)));   // statement 20 Nov -> 5 Dec
        expect(fmt(currentDueDate(20, 5, new Date(2026, 11, 21)))).toBe(fmt(new Date(2027, 0, 5)));   // statement 20 Dec -> 5 Jan
        expect(fmt(currentDueDate(1, 20, new Date(2026, 11, 3)))).toBe(fmt(new Date(2026, 11, 20)));  // statement 1 Dec -> 20 Dec
        expect(fmt(currentDueDate(31, 15, new Date(2027, 1, 10)))).toBe(fmt(new Date(2027, 1, 15)));  // statement 31 Jan -> 15 Feb
    });
    it('lists unpaid bills due soon or overdue', () => {
        const due = cardsDueSoon(accounts, () => 1200, new Date(2026, 11, 2));
        expect(due).toHaveLength(1);
        expect(due[0]).toMatchObject({ amount: 1200, daysLeft: 3 });
        expect(cardsDueSoon(accounts, () => 0, new Date(2026, 11, 2))).toHaveLength(0);
        expect(cardsDueSoon(accounts, () => 50, new Date(2026, 11, 7))[0].daysLeft).toBe(-2);
    });
});

describe('filterActivity', () => {
    const events: Event[] = [{ id: 'goa', name: 'Goa Trip', startDate: '', color: '', icon: '' }];
    const now = new Date(2026, 11, 20);
    const txs = [
        tx('bank', 250, 'Food', 18, { note: 'Swiggy dinner' }),
        tx('card', 1200, 'Fuel', 10, { eventId: 'goa' }),
        tx('bank', 5000, 'Transfer', 5, { type: 'transfer', toAccountId: 'card' }),
        tx('bank', 80, 'Food', 2, { date: new Date(2026, 10, 15).toISOString() }),
    ];
    const run = (f: Partial<typeof DEFAULT_ACTIVITY_FILTER>) => filterActivity(txs, accounts, events, { ...DEFAULT_ACTIVITY_FILTER, ...f }, now).map((t) => t.amount);
    it('defaults to this month, newest first', () => expect(run({})).toEqual([250, 1200, 5000]));
    it('searches notes, categories, accounts, events and amounts', () => {
        expect(run({ search: 'swiggy' })).toEqual([250]);
        expect(run({ search: 'goa fuel' })).toEqual([1200]);
        expect(run({ search: '5000' })).toEqual([5000]);
        expect(run({ search: 'card' })).toEqual([1200, 5000]);
    });
    it('filters by type, account (either side) and period', () => {
        expect(run({ type: 'transfer' })).toEqual([5000]);
        expect(run({ accountId: 'card' })).toEqual([1200, 5000]);
        expect(run({ period: 'last-month' })).toEqual([80]);
        expect(run({ period: 'all', category: 'Food' })).toEqual([250, 80]);
    });
});
