// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { useFinanceStore } from './useFinanceStore';
import { db } from '../lib/db';
import type { Transaction } from '../types';

const settle = () => new Promise((r) => setTimeout(r, 50));
const tx = (extra: Partial<Transaction> = {}): Transaction =>
    ({ id: 't1', accountId: 'a', amount: 100, type: 'expense', category: 'Food', date: '2026-12-01T06:30:00.000Z', ...extra });

beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    const account = { id: 'a', name: 'Bank', type: 'savings' as const, balance: 1000, openingBalance: 1000, openingSections: {}, color: 'x' };
    await db.accounts.put(account);
    useFinanceStore.setState({ accounts: [account], transactions: [], auditTrails: [] });
});

describe('bill photos through the store', () => {
    it('stores the photo apart from the transaction, and the transaction stays light', async () => {
        expect(useFinanceStore.getState().addTransaction(tx({ billImage: 'data:photo' })).ok).toBe(true);
        await settle();
        const saved = await db.transactions.get('t1');
        expect(saved).toMatchObject({ hasBill: true });
        expect(saved?.billImage).toBeUndefined();
        expect(await db.bills.get('t1')).toEqual({ id: 't1', image: 'data:photo' });
        expect(useFinanceStore.getState().transactions[0].billImage).toBeUndefined();
    });

    it('replaces or removes the photo when edited', async () => {
        useFinanceStore.getState().addTransaction(tx({ billImage: 'data:old' }));
        await settle();
        useFinanceStore.getState().editTransaction('t1', tx({ billImage: 'data:new', amount: 150 }));
        await settle();
        expect((await db.bills.get('t1'))?.image).toBe('data:new');
        useFinanceStore.getState().editTransaction('t1', tx({ amount: 150 }));
        await settle();
        expect(await db.bills.get('t1')).toBeUndefined();
        expect((await db.transactions.get('t1'))?.hasBill).toBeUndefined();
    });

    it('deletes the photo with the transaction, and Undo brings both back', async () => {
        useFinanceStore.getState().addTransaction(tx({ billImage: 'data:photo' }));
        await settle();
        const deleted = useFinanceStore.getState().transactions[0];
        useFinanceStore.getState().deleteTransaction('t1');
        await settle();
        expect(await db.bills.get('t1')).toBeUndefined();
        useFinanceStore.getState().restoreTransaction(deleted, 'data:photo');
        await settle();
        expect((await db.bills.get('t1'))?.image).toBe('data:photo');
        expect((await db.transactions.get('t1'))?.hasBill).toBe(true);
        expect(useFinanceStore.getState().accounts[0].balance).toBe(900);
    });
});
