// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { useFinanceStore } from './useFinanceStore';
import { db } from '../lib/db';
import { valueAccount } from '../lib/valuation';
import type { Account } from '../types';

const fund = { id: 'mf', name: 'Fund', type: 'mutual-fund', balance: 10000, openingBalance: 10000, color: '#000' } as Account;

beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.accounts.put(fund);
    useFinanceStore.setState({ accounts: [fund], transactions: [], investmentLogs: [] });
});

describe('recordInvestmentValues', () => {
    it('saves each value as a dated update that sets what the account is worth', async () => {
        const result = await useFinanceStore.getState().recordInvestmentValues([{ accountId: 'mf', value: 11234.567 }], '2026-12-10');
        expect(result.ok).toBe(true);
        const saved = await db.investmentLogs.toArray();
        expect(saved).toEqual([expect.objectContaining({ accountId: 'mf', type: 'value', amount: 11234.57, date: '2026-12-10' })]);
        const v = valueAccount(fund, [], useFinanceStore.getState().investmentLogs, new Date(2026, 11, 10, 18));
        expect(v).toMatchObject({ value: 11234.57, gain: 1234.57, stale: false });
    });

    it('saves nothing when no valid value is given', async () => {
        const result = await useFinanceStore.getState().recordInvestmentValues([{ accountId: 'mf', value: NaN }, { accountId: 'mf', value: -5 }], '2026-12-10');
        expect(result.ok).toBe(false);
        expect(await db.investmentLogs.count()).toBe(0);
    });
});
