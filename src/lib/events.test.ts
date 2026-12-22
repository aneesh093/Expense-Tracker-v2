import { describe, it, expect } from 'vitest';
import { computeEventTotals, computeSummary, getEventKind, getEventStatus, describeSummaryRule, monthChange } from './events';
import type { Account, Event, EventLog, EventPlan, Transaction } from '../types';

const NOW = new Date(2026, 11, 1, 10); // 1 Dec 2026
const iso = (y: number, m: number, d: number) => new Date(y, m, d, 12).toISOString();
const dateOnly = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString();

const event = (extra: Partial<Event> = {}): Event => ({
    id: 'e', name: 'Trip', startDate: dateOnly(2026, 10, 20), endDate: dateOnly(2026, 11, 10), color: '#000', icon: 'x', ...extra,
});
let n = 0;
const tx = (t: Partial<Transaction>): Transaction => ({
    id: `t${++n}`, accountId: 'sav', amount: 0, type: 'expense', category: 'Food', date: iso(2026, 10, 25), ...t,
});

describe('getEventKind / getEventStatus', () => {
    it('infers budget from plan items, tracker otherwise; explicit kind wins', () => {
        const plans: EventPlan[] = [{ id: 'p', eventId: 'e', amount: 100, description: 'x', date: iso(2026, 10, 1) }];
        expect(getEventKind(event(), plans)).toBe('budget');
        expect(getEventKind(event(), [])).toBe('tracker');
        expect(getEventKind(event({ kind: 'summary' }), plans)).toBe('summary');
    });

    it('is active through the whole end day, and open-ended events stay active', () => {
        expect(getEventStatus(event(), NOW)).toBe('active');
        expect(getEventStatus(event({ endDate: dateOnly(2026, 11, 1) }), NOW)).toBe('active');
        expect(getEventStatus(event({ endDate: dateOnly(2026, 10, 30) }), NOW)).toBe('past');
        expect(getEventStatus(event({ startDate: dateOnly(2026, 11, 5) }), NOW)).toBe('upcoming');
        expect(getEventStatus(event({ endDate: undefined, startDate: dateOnly(2020, 0, 1) }), NOW)).toBe('active');
    });
});

describe('computeEventTotals', () => {
    const txs = [
        tx({ eventId: 'e', amount: 3000, category: 'Hotel', date: iso(2026, 10, 25) }),
        tx({ eventId: 'e', amount: 1000, category: 'Food', date: iso(2026, 11, 1) }),
        tx({ eventId: 'e', amount: 1500, type: 'income', category: 'Refund', date: iso(2026, 11, 1) }),
        tx({ eventId: 'e', amount: 9999, type: 'transfer', toAccountId: 'forex' }),   // not spending
        tx({ eventId: 'other', amount: 777 }),                                          // other event
    ];
    const logs: EventLog[] = [{ id: 'l', eventId: 'e', amount: 500, type: 'expense', description: 'Cash tip', date: iso(2026, 10, 26) }];

    it('adds tagged expenses and logs, ignores transfers and other events', () => {
        const t = computeEventTotals(event(), txs, logs, [], NOW);
        expect(t.spent).toBe(4500);
        expect(t.received).toBe(1500);
        expect(t.net).toBe(3000);
        expect(t.entries).toHaveLength(4);
        expect(t.thisMonthSpent).toBe(1000);
        expect(t.lastMonthSpent).toBe(3500);
        expect(t.byMonth.map((m) => m.key)).toEqual(['2026-12', '2026-11']);
        expect(t.byCategory[0]).toEqual({ name: 'Hotel', amount: 3000 });
        expect(t.budget).toBeUndefined();
    });

    it('compares the budget with your net cost by default', () => {
        const t = computeEventTotals(event({ budget: 4000 }), txs, logs, [], NOW);
        expect(t.compared).toBe(3000);
        expect(t.remaining).toBe(1000);
        expect(t.usedPct).toBe(75);
        expect(t.daysLeft).toBe(10);          // 1 Dec .. 10 Dec inclusive
        expect(t.perDayLeft).toBe(100);
    });

    it('can compare the budget with total spent instead', () => {
        const t = computeEventTotals(event({ budget: 4000, budgetBasis: 'gross' }), txs, logs, [], NOW);
        expect(t.compared).toBe(4500);
        expect(t.remaining).toBe(-500);
        expect(t.perDayLeft).toBeUndefined();
    });

    it('uses the plan items total when no budget amount is set', () => {
        const plans: EventPlan[] = [
            { id: 'p1', eventId: 'e', amount: 2500, description: 'Flights', date: iso(2026, 10, 1) },
            { id: 'p2', eventId: 'e', amount: 2500, description: 'Hotel', date: iso(2026, 10, 1) },
        ];
        expect(computeEventTotals(event(), txs, logs, plans, NOW).budget).toBe(5000);
    });
});

describe('computeSummary (card bill payments)', () => {
    const accounts: Account[] = [
        { id: 'sav', name: 'Savings', type: 'savings', balance: 0, color: 'x' },
        { id: 'c1', name: 'HDFC', type: 'credit', balance: 0, color: 'x' },
        { id: 'c2', name: 'ICICI', type: 'credit', balance: 0, color: 'x' },
        { id: 'loan', name: 'Car loan', type: 'loan', balance: 0, color: 'x' },
    ];
    const pay = (to: string, amount: number, date: string, extra: Partial<Transaction> = {}) =>
        tx({ type: 'transfer', toAccountId: to, amount, date, category: 'Transfer', ...extra });
    const txs = [
        pay('c1', 10000, iso(2026, 11, 1)),
        pay('c2', 5000, iso(2026, 11, 1)),
        pay('c1', 8000, iso(2026, 10, 1)),
        pay('c2', 300, iso(2026, 10, 15), { isBillPayment: false }),   // not a bill payment
        pay('loan', 20000, iso(2026, 11, 1)),                           // not a card
        pay('c1', 999, iso(2026, 11, 1), { excludeFromBalance: true }), // manual, ignored
        tx({ accountId: 'c1', amount: 400 }),                           // a card spend, not a payment
    ];
    const summary = (rule: Event['summaryRule'], extra: Partial<Event> = {}) =>
        computeSummary(event({ kind: 'summary', startDate: dateOnly(2026, 0, 1), endDate: undefined, summaryRule: rule, ...extra }), txs, accounts);

    it('totals bill payments to all cards per month, with a per-card breakdown', () => {
        const s = summary({ source: 'card-payments' });
        expect(s.periods.map((p) => [p.label, p.total])).toEqual([['Dec 2026', 15000], ['Nov 2026', 8000]]);
        expect(s.periods[0].items).toEqual([
            { key: 'c1', label: 'HDFC', amount: 10000, count: 1 },
            { key: 'c2', label: 'ICICI', amount: 5000, count: 1 },
        ]);
        expect(s.total).toBe(23000);
        expect(s.averagePerMonth).toBe(11500);
    });

    it('can count payments as the previous month (paid 1 Dec -> Nov)', () => {
        const s = summary({ source: 'card-payments', previousMonth: true });
        expect(s.periods.map((p) => [p.label, p.total])).toEqual([['Nov 2026', 15000], ['Oct 2026', 8000]]);
    });

    it('can be limited to chosen cards and to the event dates', () => {
        expect(summary({ source: 'card-payments', accountIds: ['c2'] }).total).toBe(5000);
        expect(summary({ source: 'card-payments' }, { startDate: dateOnly(2026, 11, 1) }).total).toBe(15000);
    });

    it('can total spending in chosen categories', () => {
        const s = computeSummary(
            event({ kind: 'summary', startDate: dateOnly(2026, 0, 1), endDate: undefined, summaryRule: { source: 'categories', categoryNames: ['Food'] } }),
            [tx({ amount: 100, category: 'Food' }), tx({ amount: 50, category: 'Fuel' }), tx({ amount: 25, category: 'Food', type: 'income' })],
            accounts
        );
        expect(s.total).toBe(100);
    });

    it('describes the rule in plain words', () => {
        const e = event({ kind: 'summary', summaryRule: { source: 'card-payments', accountIds: ['c1'], previousMonth: true } });
        expect(describeSummaryRule(e, accounts)).toBe('Bill payments to HDFC, counted as the previous month');
    });
});

describe('monthChange', () => {
    it('gives the difference and % against last month', () => {
        expect(monthChange(1200, 1000)).toEqual({ diff: 200, pct: 20 });
        expect(monthChange(500, 1000)).toEqual({ diff: -500, pct: -50 });
        expect(monthChange(300, 0)).toEqual({ diff: 300 });
    });
});
