// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { useFinanceStore } from './useFinanceStore';
import { db } from '../lib/db';
import type { Account } from '../types';

const bank = { id: 'hdfc', name: 'HDFC Savings', type: 'savings', balance: 1000, openingBalance: 1000, color: '#000', isPrimary: true } as Account;

beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.accounts.put(bank);
    useFinanceStore.setState({ accounts: [bank], transactions: [], captured: [], captureRules: { accounts: {}, categories: {} } });
});

describe('capture and review', () => {
    it('queues a payment once, joins the second message about it, and ignores other texts', async () => {
        const s = useFinanceStore.getState();
        expect((await s.captureMessage('Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY Ref 434512345678', 'sms')).result).toBe('added');
        expect((await s.captureMessage('₹250 paid to Swiggy', 'notification')).result).toBe('merged');
        expect((await s.captureMessage('Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY Ref 434512345678', 'sms')).result).toBe('duplicate');
        expect((await s.captureMessage('123456 is your OTP', 'sms')).result).toBe('unreadable');
        const rows = await db.captured.toArray();
        expect(rows).toHaveLength(1);
        expect(rows[0].parsed).toMatchObject({ amount: 250, party: 'Swiggy', digits: '1234' });
    });

    it('adding records the transaction and remembers the account and category', async () => {
        const s = useFinanceStore.getState();
        const { item } = await s.captureMessage('Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY', 'sms');
        useFinanceStore.setState({ captured: [item!] });
        const result = await useFinanceStore.getState().addCaptured(item!.id, { accountId: 'hdfc', category: 'Food', note: 'SWIGGY', date: '2026-12-14T10:00:00.000Z' });
        expect(result.ok).toBe(true);
        expect(useFinanceStore.getState().transactions).toEqual([expect.objectContaining({ type: 'expense', amount: 250, accountId: 'hdfc', category: 'Food', note: 'SWIGGY' })]);
        expect((await db.captured.get(item!.id))?.status).toBe('added');
        expect(useFinanceStore.getState().captureRules).toEqual({ accounts: { 'HDFC:1234': 'hdfc' }, categories: { 'expense:swiggy': 'Food' } });
        expect((await useFinanceStore.getState().addCaptured(item!.id, { accountId: 'hdfc', category: 'Food', note: '', date: '2026-12-14T10:00:00.000Z' })).ok).toBe(false);
    });

    it('refuses more than the account holds, leaving it to review', async () => {
        const { item } = await useFinanceStore.getState().captureMessage('Sent Rs.5000.00 From HDFC Bank A/C *1234 To SHOP', 'sms');
        useFinanceStore.setState({ captured: [item!] });
        const result = await useFinanceStore.getState().addCaptured(item!.id, { accountId: 'hdfc', category: 'Food', note: '', date: new Date().toISOString() });
        expect(result.ok).toBe(false);
        expect((await db.captured.get(item!.id))?.status).toBe('new');
    });
});
