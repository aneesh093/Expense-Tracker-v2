import { describe, it, expect } from 'vitest';
import { computeCreditCardStats } from './creditCard';
import type { Account, Transaction } from '../types';

// Statement on the 20th. "Today" for these tests is 1 Dec 2026, so the current cycle is 21 Nov – 20 Dec.
const accounts: Account[] = [
    { id: 'cc', name: 'Card', type: 'credit', balance: 100000, color: 'x', creditCardDetails: { statementDate: 20, dueDate: 5 } },
    { id: 'sav', name: 'Savings', type: 'savings', balance: 50000, color: 'x' },
];
const at = (m: number, d: number) => new Date(2026, m, d, 12).toISOString();
const asOf = new Date(2026, 11, 1, 18);

const spend = (id: string, amount: number, date: string, extra: Partial<Transaction> = {}): Transaction =>
    ({ id, accountId: 'cc', amount, type: 'expense', category: 'x', date, ...extra });
const pay = (id: string, amount: number, date: string, extra: Partial<Transaction> = {}): Transaction =>
    ({ id, accountId: 'sav', toAccountId: 'cc', amount, type: 'transfer', category: 'Transfer', date, ...extra });

describe('computeCreditCardStats', () => {
    it('splits spends into billed (previous cycles) and unbilled (current cycle)', () => {
        const s = computeCreditCardStats(accounts, [spend('a', 2000, at(10, 10)), spend('b', 1500, at(11, 1))], 'cc', asOf);
        expect(s.billed).toBe(2000);
        expect(s.unbilled).toBe(1500);
    });

    it('bill payments reduce billed, never below zero', () => {
        const tx = [spend('a', 2000, at(10, 10)), pay('p', 2500, at(10, 25))];
        expect(computeCreditCardStats(accounts, tx, 'cc', asOf).billed).toBe(0);
    });

    it('a transfer flagged as NOT a bill payment does not reduce the bill', () => {
        const tx = [spend('a', 2000, at(10, 10)), pay('p', 2000, at(10, 25), { isBillPayment: false })];
        expect(computeCreditCardStats(accounts, tx, 'cc', asOf).billed).toBe(2000);
    });

    it('adjustments always count as billed, even in the current cycle', () => {
        const s = computeCreditCardStats(accounts, [spend('a', 300, at(11, 1), { isAdjustment: true })], 'cc', asOf);
        expect(s.billed).toBe(300);
        expect(s.unbilled).toBe(0);
    });

    it('ignores transactions excluded from balance and other accounts', () => {
        const tx = [spend('a', 999, at(11, 1), { excludeFromBalance: true }), { ...spend('b', 50, at(11, 1)), accountId: 'sav' }];
        const s = computeCreditCardStats(accounts, tx, 'cc', asOf);
        expect(s.billed + s.unbilled).toBe(0);
    });

    it('returns zeros for non-card accounts', () => {
        expect(computeCreditCardStats(accounts, [], 'sav', asOf)).toMatchObject({ billed: 0, unbilled: 0 });
    });
});
