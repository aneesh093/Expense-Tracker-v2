import { describe, it, expect } from 'vitest';
import { payFromAccounts, defaultPayFrom, paymentDate, billPaymentTransaction } from './billPayment';
import { computeCreditCardStats } from './creditCard';
import { deriveAccounts, validateTransaction } from './ledger';
import type { Account, Transaction } from '../types';

const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account =>
    ({ id, name: id, type, balance: 1000, color: '#000', ...extra }) as Account;
const card = acc('card', 'credit', { name: 'Regalia', creditCardDetails: { statementDate: 5, dueDate: 22 } as Account['creditCardDetails'] });
const accounts = [acc('salary', 'savings'), acc('wallet', 'cash'), acc('main', 'savings', { isPrimary: true }), card,
    acc('home', 'loan'), acc('mf', 'mutual-fund'), acc('fd', 'fixed-deposit')];

describe('payFromAccounts', () => {
    it('offers everyday money accounts only, primary first', () => {
        expect(payFromAccounts(accounts).map((a) => a.id)).toEqual(['main', 'salary', 'wallet']);
    });
});

describe('defaultPayFrom', () => {
    it('picks the account the last bill was paid from, else the primary one', () => {
        expect(defaultPayFrom('card', accounts, [])).toBe('main');
        const paid = [
            { id: 'p1', type: 'transfer', accountId: 'wallet', toAccountId: 'card', amount: 1, category: 'Transfer', date: '2026-10-20T10:00:00Z' },
            { id: 'p2', type: 'transfer', accountId: 'salary', toAccountId: 'card', amount: 1, category: 'Transfer', date: '2026-11-20T10:00:00Z' },
        ] as Transaction[];
        expect(defaultPayFrom('card', accounts, paid)).toBe('salary');
    });
});

describe('paymentDate', () => {
    const now = new Date(2026, 11, 14, 18, 30);
    it('is now for today, midday for another day', () => {
        expect(paymentDate('2026-12-14', now)).toBe(now.toISOString());
        expect(new Date(paymentDate('2026-12-10', now))).toEqual(new Date(2026, 11, 10, 12));
    });
});

describe('billPaymentTransaction', () => {
    // Spent 1,500.50 in the cycle before the 5 Dec statement → billed on 14 Dec
    const spend = { id: 's', type: 'expense', accountId: 'card', amount: 1500.5, category: 'Food', date: new Date(2026, 10, 20, 10).toISOString() } as Transaction;
    const now = new Date(2026, 11, 14, 18);
    const billedAfter = (pay: Transaction) => computeCreditCardStats(accounts, [spend, pay], 'card', now).billed;

    it('makes a bill-payment transfer into the card', () => {
        const t = billPaymentTransaction({ id: 'x', card, fromAccountId: 'main', amount: 1500.5, day: '2026-12-14', manual: false, now });
        expect(t).toMatchObject({ type: 'transfer', accountId: 'main', toAccountId: 'card', amount: 1500.5, isBillPayment: true, note: 'Regalia bill' });
        expect(t.paidOutsideApp).toBeUndefined();
        expect(computeCreditCardStats(accounts, [spend], 'card', now).billed).toBe(1500.5);
        expect(billedAfter(t)).toBe(0);
    });

    it('a manual payment also clears the bill and the debt, without touching the bank balance', () => {
        const t = billPaymentTransaction({ id: 'x', card, fromAccountId: 'main', amount: 1500.5, day: '2026-12-14', manual: true, now });
        expect(t.paidOutsideApp).toBe(true);
        expect(billedAfter(t)).toBe(0);
        const before = deriveAccounts([{ ...card, openingBalance: 0 }, { ...accounts[2], openingBalance: 1000 }], [spend]);
        const after = deriveAccounts([{ ...card, openingBalance: 0 }, { ...accounts[2], openingBalance: 1000 }], [spend, t]);
        expect(before.map((a) => a.balance)).toEqual([-1500.5, 1000]);
        expect(after.map((a) => a.balance)).toEqual([0, 1000]);
        // And it needs no money in the "from" account
        expect(validateTransaction([{ ...accounts[2], balance: 0 }, card], t).ok).toBe(true);
    });
});
