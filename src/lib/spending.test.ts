import { describe, it, expect } from 'vitest';
import { spendByDay } from './spending';
import type { Account, Transaction } from '../types';

const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({ id, name: id, type, balance: 0, color: 'x', ...extra });
const accounts = [
    acc('bank', 'savings'), acc('card', 'credit'), acc('excluded', 'savings', { includeInNetWorth: false }),
    acc('invest', 'other', { group: 'investment' }), acc('otherDefault', 'other'), acc('otherBank', 'other', { group: 'banking' }),
];
let n = 0;
const tx = (accountId: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
    id: `t${++n}`, accountId, amount, type: 'expense', category: 'x', date: new Date(2026, 11, 3, 14).toISOString(), ...extra,
});
const day = (txs: Transaction[]) => spendByDay(txs, accounts).get('2026-12-03') ?? 0;

describe('spendByDay', () => {
    it('is not reduced by income to an investment account (3000 + 120, income 6999)', () => {
        expect(day([tx('bank', 3000), tx('bank', 120), tx('invest', 6999, { type: 'income' })])).toBe(3120);
    });
    it('is not reduced by salary either, so it never goes negative', () => {
        expect(day([tx('bank', 500), tx('bank', 230000, { type: 'income' })])).toBe(500);
        expect(day([tx('bank', 230000, { type: 'income' })])).toBe(0);
    });
    it('counts everyday accounts and leaves out investments, excluded accounts, transfers and manual entries', () => {
        expect(day([tx('bank', 1), tx('card', 2), tx('otherBank', 4)])).toBe(7);
        expect(day([
            tx('invest', 10), tx('otherDefault', 10), tx('excluded', 10), tx('gone', 10),
            tx('bank', 10, { type: 'transfer', toAccountId: 'card' }), tx('bank', 10, { excludeFromBalance: true }),
        ])).toBe(0);
    });
    it('groups by local day, including late evening', () => {
        const days = spendByDay([tx('bank', 5, { date: new Date(2026, 11, 3, 23, 59).toISOString() }), tx('bank', 6, { date: new Date(2026, 11, 4, 0, 1).toISOString() })], accounts);
        expect([...days]).toEqual([['2026-12-03', 5], ['2026-12-04', 6]]);
    });
});
