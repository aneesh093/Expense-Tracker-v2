import { describe, it, expect } from 'vitest';
import { recentChoices, addButtonTarget } from './quickEntry';
import type { Transaction } from '../types';

let n = 0;
const tx = (accountId: string, category: string, day: number, type: Transaction['type'] = 'expense'): Transaction =>
    ({ id: `t${++n}`, accountId, category, amount: 1, type, date: new Date(2026, 11, day).toISOString() });

describe('recentChoices', () => {
    const txs = [tx('a', 'Food', 1), tx('b', 'Fuel', 5), tx('a', 'Food', 4), tx('c', 'Rent', 3), tx('d', 'Salary', 6, 'income')];
    it('lists the most recently used first, without repeats, for that type only', () => {
        expect(recentChoices(txs, 'expense')).toEqual({ accountIds: ['b', 'a', 'c'], categoryNames: ['Fuel', 'Food', 'Rent'] });
        expect(recentChoices(txs, 'income')).toEqual({ accountIds: ['d'], categoryNames: ['Salary'] });
    });
    it('limits how many are offered', () => {
        expect(recentChoices(txs, 'expense', 1).accountIds).toEqual(['b']);
    });
    it('has no categories for transfers', () => {
        expect(recentChoices([tx('a', 'Transfer', 1, 'transfer')], 'transfer').categoryNames).toEqual([]);
    });
});

describe('addButtonTarget', () => {
    it('pre-fills from the account or event being viewed', () => {
        expect(addButtonTarget('/accounts/abc')).toBe('/add?accountId=abc');
        expect(addButtonTarget('/accounts/values')).toBeNull(); // the values screen has its own Save button
        expect(addButtonTarget('/events/e1')).toBe('/add?eventId=e1');
    });
    it('shows a plain add on list screens', () => {
        expect(addButtonTarget('/accounts')).toBe('/add');
        expect(addButtonTarget('/reports')).toBe('/add');
    });
    it('hides on Home, forms and settings', () => {
        for (const p of ['/', '/add', '/edit/x', '/events/new', '/events/edit/x', '/logs/new', '/settings', '/settings/sync']) {
            expect(addButtonTarget(p)).toBeNull();
        }
    });
});
