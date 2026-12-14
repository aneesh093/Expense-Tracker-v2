// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup, act } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { routes } from '../routes';
import { useFinanceStore } from '../store/useFinanceStore';
import { db } from '../lib/db';
import type { Account, Category, Event, EventLog, EventPlan, Mandate, Transaction } from '../types';

/**
 * Opens every screen with a small set of made-up data and checks that it renders without crashing.
 * It doesn't check what the screens show; the logic behind them has its own tests.
 */

// Browser features jsdom doesn't have
beforeAll(() => {
    class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    window.matchMedia ??= ((query: string) => ({
        matches: false, media: query, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    window.scrollTo = () => {};
    Element.prototype.scrollIntoView ??= () => {};
});

const now = new Date();
const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString();

const accounts: Account[] = [
    { id: 'bank', name: 'Test Bank', type: 'savings', balance: 5000, openingBalance: 5000, color: '#3b82f6', order: 0 },
    { id: 'card', name: 'Test Card', type: 'credit', balance: 0, openingBalance: 0, color: '#ef4444', order: 1, creditLimit: 50000, billingDay: 5, dueDay: 20 },
    { id: 'fund', name: 'Test Fund', type: 'mutual-fund', balance: 1000, openingBalance: 1000, currentAmount: 1200, color: '#10b981', order: 2 },
    { id: 'cash', name: 'Wallet', type: 'cash', balance: 300, openingBalance: 300, color: '#f59e0b', order: 3 },
] as Account[];

const categories: Category[] = [
    { id: 'c-food', name: 'Food', type: 'expense', icon: 'Utensils', color: '#f97316', limit: 3000 },
    { id: 'c-rent', name: 'Rent', type: 'expense', icon: 'Home', color: '#6366f1' },
    { id: 'c-pay', name: 'Salary', type: 'income', icon: 'Briefcase', color: '#22c55e' },
    { id: 'c-tr', name: 'Transfer', type: 'transfer', icon: 'ArrowRightLeft', color: '#64748b' },
] as Category[];

const events: Event[] = [
    { id: 'e-trip', name: 'Test Trip', kind: 'budget', budget: 10000, startDate: iso(10), endDate: iso(-10), color: '#0ea5e9', icon: 'Plane' },
    { id: 'e-city', name: 'Test City', kind: 'tracker', startDate: iso(60), color: '#a855f7', icon: 'MapPin' },
    { id: 'e-bills', name: 'Card bills', kind: 'summary', startDate: iso(90), color: '#14b8a6', icon: 'CreditCard', summaryRule: { source: 'card-payments' } },
] as Event[];

const transactions: Transaction[] = [
    { id: 't-food', accountId: 'bank', amount: 250, type: 'expense', category: 'Food', date: iso(1), note: 'Lunch', eventId: 'e-trip' },
    { id: 't-card', accountId: 'card', amount: 900, type: 'expense', category: 'Food', date: iso(3), hasBill: true },
    { id: 't-refund', accountId: 'bank', amount: 50, type: 'income', category: 'Food', date: iso(1), isRefund: true },
    { id: 't-pay', accountId: 'bank', amount: 40000, type: 'income', category: 'Salary', date: iso(5) },
    { id: 't-bill', accountId: 'bank', toAccountId: 'card', amount: 900, type: 'transfer', category: 'Transfer', date: iso(2), isBillPayment: true },
    { id: 't-sip', accountId: 'bank', toAccountId: 'fund', amount: 1000, type: 'transfer', category: 'Transfer', date: iso(4) },
] as Transaction[];

const eventLogs: EventLog[] = [{ id: 'l-1', eventId: 'e-trip', amount: 120, type: 'expense', description: 'Taxi', date: iso(2) }];
const eventPlans: EventPlan[] = [{ id: 'p-1', eventId: 'e-trip', amount: 3000, description: 'Hotel', date: iso(-5) }];
const mandates: Mandate[] = [
    { id: 'm-sip', sourceAccountId: 'bank', destinationAccountId: 'fund', amount: 1000, dayOfMonth: 10, description: 'SIP', isEnabled: true },
    { id: 'm-rent', sourceAccountId: 'bank', destinationAccountId: '', amount: 15000, dayOfMonth: 1, description: 'Rent', isEnabled: true, kind: 'expense', category: 'Rent' },
] as Mandate[];

const auditTrails = [
    { id: 'a-1', timestamp: iso(1), action: 'update', entityType: 'transaction', entityId: 't-food', details: { previous: { ...transactions[0], amount: 200 }, current: transactions[0] } },
    { id: 'a-2', timestamp: iso(2), action: 'delete', entityType: 'transaction', entityId: 'x', details: { previous: transactions[1] } },
];

const ROUTES = [
    '/', '/accounts', '/accounts/bank', '/accounts/card', '/accounts/fund', '/accounts/values', '/review', '/settings/capture',
    '/add', '/add?type=income', '/edit/t-food', '/edit/t-card', '/edit/t-bill', '/add?from=t-food',
    '/events', '/events/new', '/events/edit/e-trip', '/events/e-trip', '/events/e-city', '/events/e-bills',
    '/reports', '/reports/transactions', '/activity', '/budgets', '/mandates', '/categories',
    '/logs/new?eventId=e-trip', '/logs/edit/l-1', '/plans/new?eventId=e-trip', '/plans/edit/p-1',
    '/settings', '/settings/preferences', '/settings/account-order', '/settings/transactions', '/settings/sync',
    '/settings/security', '/settings/audit-trail', '/settings/backup', '/settings/about', '/settings/user-guide',
    '/settings/reports',
];

let errors: string[] = [];
beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await Promise.all([
        db.accounts.bulkPut(accounts), db.categories.bulkPut(categories), db.events.bulkPut(events),
        db.transactions.bulkPut(transactions), db.eventLogs.bulkPut(eventLogs), db.eventPlans.bulkPut(eventPlans),
        db.mandates.bulkPut(mandates),
    ]);
    useFinanceStore.setState({
        accounts, categories, events, transactions, eventLogs, eventPlans, mandates,
        auditTrails: auditTrails as never, isLocked: false, isInitialized: true,
    } as never);
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => { errors.push(args.map(String).join(' ')); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('every screen opens', () => {
    it.each(ROUTES)('%s', async (path) => {
        const router = createMemoryRouter(routes, { initialEntries: [path] });
        render(<RouterProvider router={router} />);
        // Wait for the code-split page to load and show something
        await waitFor(() => expect(screen.getByRole('main').textContent?.trim()).not.toBe(''), { timeout: 4000 });
        await act(() => new Promise((r) => setTimeout(r, 30)));
        expect(screen.queryByText(/Unexpected Application Error/i)).toBeNull();
        expect(router.state.location.pathname).toBe(path.split('?')[0]); // not bounced to "/" by the catch-all
        expect(errors.filter((e) => !/not wrapped in act/.test(e))).toEqual([]);
    });
});
