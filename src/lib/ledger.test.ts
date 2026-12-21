import { describe, it, expect } from 'vitest';
import { applyTransaction, validateTransaction, changedAccounts, round2, deriveAccounts, withOpening } from './ledger';
import type { Account, Transaction } from '../types';

const acc = (id: string, type: Account['type'], balance: number, extra: Partial<Account> = {}): Account => ({
    id, name: id, type, balance, color: 'blue', ...extra,
});

let seq = 0;
const tx = (t: Partial<Transaction> & Pick<Transaction, 'type' | 'accountId' | 'amount'>): Transaction => ({
    id: `t${++seq}`, category: 'x', date: '2026-12-01T06:30:00.000Z', ...t,
});

const byId = (accounts: Account[], id: string) => accounts.find((a) => a.id === id)!;

describe('applyTransaction', () => {
    const accounts = [acc('sav', 'savings', 1000), acc('loan', 'loan', 5000), acc('cc', 'credit', 0)];

    it('expense lowers a savings balance, income raises it', () => {
        expect(byId(applyTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount: 200 }), 1), 'sav').balance).toBe(800);
        expect(byId(applyTransaction(accounts, tx({ type: 'income', accountId: 'sav', amount: 200 }), 1), 'sav').balance).toBe(1200);
    });

    it('transfer into a loan reduces what is owed; transfer out of savings lowers it', () => {
        const after = applyTransaction(accounts, tx({ type: 'transfer', accountId: 'sav', toAccountId: 'loan', amount: 300 }), 1);
        expect(byId(after, 'sav').balance).toBe(700);
        expect(byId(after, 'loan').balance).toBe(4700);
    });

    it('expense on a loan increases what is owed', () => {
        expect(byId(applyTransaction(accounts, tx({ type: 'expense', accountId: 'loan', amount: 50 }), 1), 'loan').balance).toBe(5050);
    });

    it('revert exactly undoes apply', () => {
        const t = tx({ type: 'transfer', accountId: 'sav', toAccountId: 'loan', amount: 123.45 });
        const back = applyTransaction(applyTransaction(accounts, t, 1), t, -1);
        expect(back.map((a) => a.balance)).toEqual(accounts.map((a) => a.balance));
    });

    it('excluded transactions do not touch balances', () => {
        const t = tx({ type: 'expense', accountId: 'sav', amount: 999, excludeFromBalance: true });
        expect(applyTransaction(accounts, t, 1)).toBe(accounts);
    });

    it('updates source and destination sections', () => {
        const withSections = [
            acc('a', 'savings', 1000, { sections: [{ id: 's1', name: 'Rent', amount: 600 }] }),
            acc('b', 'savings', 0, { sections: [{ id: 's2', name: 'Trip', amount: 0 }] }),
        ];
        const after = applyTransaction(withSections, tx({ type: 'transfer', accountId: 'a', toAccountId: 'b', amount: 100, sectionId: 's1', toSectionId: 's2' }), 1);
        expect(byId(after, 'a').sections![0].amount).toBe(500);
        expect(byId(after, 'b').sections![0].amount).toBe(100);
    });

    it('rounds to paise so decimals do not drift', () => {
        let accs = [acc('sav', 'savings', 0)];
        for (let i = 0; i < 10; i++) accs = applyTransaction(accs, tx({ type: 'income', accountId: 'sav', amount: 0.1 }), 1);
        expect(accs[0].balance).toBe(1);
        expect(round2(0.1 + 0.2)).toBe(0.3);
    });

    it('skips accounts that no longer exist and keeps untouched accounts identical', () => {
        const t = tx({ type: 'transfer', accountId: 'gone', toAccountId: 'sav', amount: 10 });
        const after = applyTransaction(accounts, t, 1);
        expect(byId(after, 'sav').balance).toBe(1010);
        expect(changedAccounts(accounts, after).map((a) => a.id)).toEqual(['sav']);
    });
});

describe('validateTransaction', () => {
    const accounts = [
        acc('sav', 'savings', 1000, { sections: [{ id: 's1', name: 'Rent', amount: 300 }] }),
        acc('loan', 'loan', 5000),
        acc('cc', 'credit', 0),
    ];

    it('rejects zero, negative and non-numeric amounts', () => {
        for (const amount of [0, -5, NaN, Infinity]) {
            expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount })).ok).toBe(false);
        }
    });

    it('blocks an expense larger than the balance', () => {
        expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount: 1000 })).ok).toBe(true);
        expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount: 1000.01 })).ok).toBe(false);
    });

    it('blocks a transfer larger than the balance (previously allowed)', () => {
        const r = validateTransaction(accounts, tx({ type: 'transfer', accountId: 'sav', toAccountId: 'loan', amount: 1500 }));
        expect(r.ok).toBe(false);
    });

    it('limits spending from a section to that section', () => {
        expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount: 400, sectionId: 's1' })).ok).toBe(false);
        expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount: 300, sectionId: 's1' })).ok).toBe(true);
    });

    it('lets cards and loans go beyond their balance', () => {
        expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'cc', amount: 99999 })).ok).toBe(true);
        expect(validateTransaction(accounts, tx({ type: 'transfer', accountId: 'loan', toAccountId: 'sav', amount: 99999 })).ok).toBe(true);
    });

    it('skips the balance check for transactions excluded from balance', () => {
        expect(validateTransaction(accounts, tx({ type: 'expense', accountId: 'sav', amount: 5000, excludeFromBalance: true })).ok).toBe(true);
    });

    it('requires a different, existing destination for transfers', () => {
        expect(validateTransaction(accounts, tx({ type: 'transfer', accountId: 'sav', amount: 1 })).ok).toBe(false);
        expect(validateTransaction(accounts, tx({ type: 'transfer', accountId: 'sav', toAccountId: 'sav', amount: 1 })).ok).toBe(false);
        expect(validateTransaction(accounts, tx({ type: 'transfer', accountId: 'sav', toAccountId: 'nope', amount: 1 })).ok).toBe(false);
    });

    it('blocks new income on a loan, but allows editing an existing one', () => {
        const income = tx({ type: 'income', accountId: 'loan', amount: 10 });
        expect(validateTransaction(accounts, income).ok).toBe(false);
        expect(validateTransaction(accounts, income, income).ok).toBe(true);
    });

    it('allows editing a transfer whose other account was deleted', () => {
        const old = tx({ type: 'transfer', accountId: 'gone', toAccountId: 'sav', amount: 10 });
        expect(validateTransaction(accounts, { ...old, amount: 20 }, old).ok).toBe(true);
        expect(validateTransaction(accounts, { ...old, amount: 20 }).ok).toBe(false);
    });

    it('an edit is checked against balances with the old version reverted', () => {
        const old = tx({ type: 'expense', accountId: 'sav', amount: 900 });
        const after = applyTransaction(accounts, old, 1); // balance 100
        const reverted = applyTransaction(after, old, -1); // back to 1000
        expect(validateTransaction(after, { ...old, amount: 950 }, old).ok).toBe(false);
        expect(validateTransaction(reverted, { ...old, amount: 950 }, old).ok).toBe(true);
    });
});

describe('calculated balances', () => {
    const sav = acc('sav', 'savings', 1000, { sections: [{ id: 's1', name: 'Rent', amount: 300 }] });
    const loan = acc('loan', 'loan', 5000);
    const past = [
        tx({ type: 'expense', accountId: 'sav', amount: 200, sectionId: 's1' }),
        tx({ type: 'transfer', accountId: 'sav', toAccountId: 'loan', amount: 100 }),
        tx({ type: 'expense', accountId: 'sav', amount: 999, excludeFromBalance: true }),
    ];
    const converted = [sav, loan].map((a) => withOpening(a, past));

    it('converting an account keeps the balance and sections it shows today', () => {
        const now = deriveAccounts(converted, past);
        expect(now.map((a) => a.balance)).toEqual([1000, 5000]);
        expect(now[0].sections![0].amount).toBe(300);
        expect(converted[0].openingBalance).toBe(1300);
    });

    it('matches the step-by-step ledger for adds, edits and deletes', () => {
        const extra = tx({ type: 'transfer', accountId: 'sav', toAccountId: 'loan', amount: 12.34, sectionId: 's1' });
        expect(deriveAccounts(converted, [...past, extra])).toEqual(applyTransaction(converted, extra, 1));
        expect(deriveAccounts(converted, past.slice(1))).toEqual(applyTransaction(converted, past[0], -1));
    });

    it('merges entries from two offline devices without losing either', () => {
        const a = tx({ type: 'expense', accountId: 'sav', amount: 100 });
        const b = tx({ type: 'expense', accountId: 'sav', amount: 50 });
        expect(deriveAccounts(converted, [...past, a, b])[0].balance).toBe(850);
    });

    it('leaves accounts that are not converted yet as they are', () => {
        expect(deriveAccounts([sav], past)).toEqual([sav]);
    });
});

describe('moving money between sections of one account', () => {
    const sav = acc('sav', 'savings', 1000, {
        openingBalance: 1000,
        sections: [{ id: 'food', name: 'Food', amount: 400 }, { id: 'rent', name: 'Rent', amount: 500 }],
        openingSections: { food: 400, rent: 500 },
    });
    const move = (amount: number, extra: Partial<Transaction> = {}) =>
        tx({ type: 'transfer', accountId: 'sav', toAccountId: 'sav', amount, sectionId: 'food', toSectionId: 'rent', ...extra });

    it('moves it between the sections and leaves the balance alone', () => {
        const [after] = deriveAccounts([sav], [move(150)]);
        expect(after.balance).toBe(1000);
        expect(after.sections!.map((s) => s.amount)).toEqual([250, 650]);
    });

    it('needs two different sections, and no more than the section holds', () => {
        expect(validateTransaction([sav], move(150)).ok).toBe(true);
        expect(validateTransaction([sav], move(401)).ok).toBe(false);
        expect(validateTransaction([sav], move(10, { toSectionId: 'food' })).ok).toBe(false);
        expect(validateTransaction([sav], move(10, { toSectionId: undefined })).ok).toBe(false);
        expect(validateTransaction([sav], move(10, { sectionId: undefined })).ok).toBe(false);
    });

    it("isn't allowed on cards and loans", () => {
        const card = acc('cc', 'credit', 0, { sections: [{ id: 'a', name: 'A', amount: 0 }, { id: 'b', name: 'B', amount: 0 }] });
        expect(validateTransaction([card], tx({ type: 'transfer', accountId: 'cc', toAccountId: 'cc', amount: 5, sectionId: 'a', toSectionId: 'b' })).ok).toBe(false);
    });
});
