// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { useFinanceStore } from './useFinanceStore';
import { db } from '../lib/db';
import type { Account } from '../types';
import type { StatementChoice } from '../lib/statement';

const card = { id: 'card', name: 'Card', type: 'credit', balance: 0, openingBalance: 0, color: '#000' } as Account;
const bank = { id: 'bank', name: 'Bank', type: 'savings', balance: 1000, openingBalance: 1000, color: '#000' } as Account;
const line = (over: Partial<StatementChoice>): StatementChoice =>
    ({ kind: 'purchase', amount: 100, date: '2026-12-01T06:30:00.000Z', description: 'SWIGGY BLR', category: 'Food', remember: true, ...over });

beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.accounts.bulkPut([card, bank]);
    useFinanceStore.setState({ accounts: [card, bank], transactions: [], captureRules: { accounts: {}, categories: {} } });
});

describe('addStatementLines', () => {
    it('records purchases and refunds on their dates and remembers chosen categories only', () => {
        const r = useFinanceStore.getState().addStatementLines('card', [line({}), line({ kind: 'refund', amount: 40, description: 'MYNTRA', remember: false })]);
        expect(r.ok && r.ids.length).toBe(2);
        const s = useFinanceStore.getState();
        expect(s.transactions).toEqual([
            expect.objectContaining({ type: 'expense', accountId: 'card', amount: 100, category: 'Food', note: 'SWIGGY BLR', date: '2026-12-01T06:30:00.000Z' }),
            expect.objectContaining({ type: 'income', isRefund: true, amount: 40 }),
        ]);
        expect(Math.abs(s.accounts.find((a) => a.id === 'card')!.balance)).toBe(60);
        expect(s.captureRules.categories).toEqual({ 'expense:swiggy blr': 'Food' });
    });
    it('adds nothing when a line is refused, or when the account is not a credit card', () => {
        expect(useFinanceStore.getState().addStatementLines('card', [line({}), line({ amount: 0 })]).ok).toBe(false);
        expect(useFinanceStore.getState().addStatementLines('bank', [line({})]).ok).toBe(false);
        expect(useFinanceStore.getState().transactions).toEqual([]);
    });
});
