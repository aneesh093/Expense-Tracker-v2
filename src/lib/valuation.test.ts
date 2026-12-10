import { describe, it, expect } from 'vitest';
import { investedAt, valueAccount, valueAccounts, valueHistory, canBeValued, shownValue } from './valuation';
import type { Account, InvestmentLog, Transaction } from '../types';

const fund = (extra: Partial<Account> = {}): Account =>
    ({ id: 'mf', name: 'Index Fund', type: 'mutual-fund', balance: 15000, openingBalance: 0, color: '#000', ...extra }) as Account;
const sip = (id: string, date: string, amount = 5000): Transaction =>
    ({ id, accountId: 'bank', toAccountId: 'mf', type: 'transfer', amount, category: 'Transfer', date: `${date}T10:00:00.000Z` }) as Transaction;
const log = (id: string, date: string, amount: number, type: InvestmentLog['type'] = 'value'): InvestmentLog => ({ id, accountId: 'mf', date, amount, type });

// Three SIPs of 5,000: Oct, Nov, Dec → invested 15,000 today
const txs = [sip('s1', '2026-10-05'), sip('s2', '2026-11-05'), sip('s3', '2026-12-05')];
const now = new Date(2026, 11, 10, 12); // 10 Dec 2026

describe('investedAt', () => {
    it('takes later movements back out of the balance', () => {
        expect(investedAt(fund(), txs, new Date(2026, 10, 30))).toBe(10000);
        expect(investedAt(fund(), txs, new Date(2026, 9, 1))).toBe(0);
        expect(investedAt(fund(), txs, now)).toBe(15000);
    });
});

describe('valueAccount', () => {
    it('is invested, with a reminder, before any update', () => {
        expect(valueAccount(fund(), txs, [], now)).toMatchObject({ invested: 15000, value: 15000, gain: 0, source: 'none', stale: true });
    });

    it('uses the latest value update', () => {
        const v = valueAccount(fund(), txs, [log('a', '2026-12-08', 16200)], now);
        expect(v).toMatchObject({ value: 16200, gain: 1200, asOf: '2026-12-08', daysOld: 2, stale: false });
        expect(v.gainPct).toBeCloseTo(8);
    });

    it('adds money put in after the update on top of the known gain', () => {
        // Worth 11,000 at the end of Nov (10,000 invested), then the Dec SIP of 5,000
        const v = valueAccount(fund(), txs, [log('a', '2026-11-30', 11000)], now);
        expect(v).toMatchObject({ invested: 15000, gain: 1000, value: 16000, stale: true, daysOld: 10 });
    });

    it('counts older profit/loss entries as a running gain', () => {
        const v = valueAccount(fund(), txs, [log('p1', '2026-11-01', 300, 'profit'), log('p2', '2026-12-01', -100, 'profit')], now);
        expect(v).toMatchObject({ gain: 200, value: 15200, source: 'update' });
        // A later value update replaces the running gain
        const w = valueAccount(fund(), txs, [log('p1', '2026-11-01', 300, 'profit'), log('v', '2026-12-09', 15500)], now);
        expect(w.gain).toBe(500);
    });

    it('falls back to the older Current Amount field, without a date', () => {
        expect(valueAccount(fund({ currentAmount: 17000 }), txs, [], now)).toMatchObject({ value: 17000, gain: 2000, source: 'legacy', stale: true });
    });

    it('ignores other accounts\' updates and future-dated ones', () => {
        const other = { ...log('x', '2026-12-08', 99999), accountId: 'other' };
        expect(valueAccount(fund(), txs, [other, log('f', '2026-12-20', 50000)], now).source).toBe('none');
    });

    it('only reminds market accounts that were never updated', () => {
        const land = fund({ id: 'land', type: 'land', balance: 500000 });
        expect(valueAccount(land, [], [], now).stale).toBe(false);
    });
});

describe('valueAccounts and shownValue', () => {
    it('values investment accounts and leaves bank accounts at their balance', () => {
        const bank = { id: 'bank', name: 'Bank', type: 'savings', balance: 900, color: '#000' } as Account;
        const map = valueAccounts([fund(), bank], txs, [log('a', '2026-12-08', 16200)], now);
        expect(canBeValued(bank)).toBe(false);
        expect(shownValue(fund(), map)).toBe(16200);
        expect(shownValue(bank, map)).toBe(900);
    });
});

describe('valueHistory', () => {
    it('gives invested and value at each month end', () => {
        const h = valueHistory([fund()], txs, [log('a', '2026-11-30', 11000)], 3, now);
        expect(h.map((p) => [p.key, p.invested, p.value])).toEqual([
            ['2026-10', 5000, 5000],    // before the first update: no gain known
            ['2026-11', 10000, 11000],
            ['2026-12', 15000, 16000],
        ]);
    });
    it('ends on today\'s value, including the older Current Amount field', () => {
        const h = valueHistory([fund({ currentAmount: 17000 })], txs, [], 2, now);
        expect(h.map((p) => p.value)).toEqual([10000, 17000]);
    });
});
