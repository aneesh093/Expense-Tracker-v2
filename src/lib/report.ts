import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns';
import type { Account, Category, Event, EventLog, Transaction } from '../types';
import { isRefund } from './spending';
import { round2 } from './ledger';

/**
 * Report calculations, shared by the Reports screen and the automatic monthly PDF
 * so both always show the same figures.
 */

export interface ReportFilter {
    accountId?: string;   // 'all' or missing = every account
    category?: string;    // category name
    eventId?: string;
}

const isAll = (v?: string) => !v || v === 'all';
const inPeriod = (date: string, start: Date, end: Date) => {
    const d = new Date(date);
    return d >= start && d <= end;
};

/** Accounts a report covers: those not left out of reports or net worth. */
export const reportAccounts = (accounts: Account[]) =>
    accounts.filter((a) => a.includeInReports !== false && a.includeInNetWorth !== false);

/** Transactions a report counts for the period, after the report's own filters. */
export function reportTransactions(
    transactions: Transaction[], accounts: Account[], events: Event[], start: Date, end: Date, filter: ReportFilter = {}
): Transaction[] {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const included = new Set(reportAccounts(accounts).map((a) => a.id));
    const excludedEvents = new Set(events.filter((e) => e.includeInReports === false).map((e) => e.id));

    return transactions.filter((t) => {
        if (!inPeriod(t.date, start, end)) return false;
        if (byId.get(t.accountId)?.includeInNetWorth === false) return false;
        if (t.toAccountId && byId.get(t.toAccountId)?.includeInNetWorth === false) return false;
        if (t.eventId && excludedEvents.has(t.eventId)) return false;
        const counted = t.excludeFromBalance || included.size === 0 || included.has(t.accountId) || (!!t.toAccountId && included.has(t.toAccountId));
        if (!counted) return false;
        if (!isAll(filter.accountId) && t.accountId !== filter.accountId && t.toAccountId !== filter.accountId) return false;
        if (!isAll(filter.category) && t.category !== filter.category) return false;
        if (!isAll(filter.eventId) && t.eventId !== filter.eventId) return false;
        return true;
    });
}

/** Event logs for the period. Logs have no category, so a category filter leaves none. */
export function reportEventLogs(logs: EventLog[], events: Event[], start: Date, end: Date, filter: ReportFilter = {}): EventLog[] {
    if (!isAll(filter.category)) return [];
    const excludedEvents = new Set(events.filter((e) => e.includeInReports === false).map((e) => e.id));
    return logs.filter((l) =>
        !(l.eventId && excludedEvents.has(l.eventId)) &&
        (isAll(filter.eventId) || l.eventId === filter.eventId) &&
        inPeriod(l.date, start, end));
}

/** A transfer into a stock or mutual fund account counts as investing. */
export const isInvestmentTransfer = (t: Transaction, accountsById: Map<string, Account>) => {
    if (t.type !== 'transfer' || !t.toAccountId) return false;
    const type = accountsById.get(t.toAccountId)?.type;
    return type === 'stock' || type === 'mutual-fund';
};

export interface ReportTotals {
    totalIncome: number;
    totalExpense: number;          // expenses minus refunds
    totalInvestment: number;
    manualTotalExpense: number;    // manual (not in balance) expenses minus manual refunds
    logExpense: number;            // event logs: money spent
    logIncome: number;             // event logs: money received back
    totalTransferIn: number;
    totalTransferOut: number;
    totalCreditCardPayment: number;
    totalLoanRepayment: number;
}

/**
 * Period totals. Event logs are kept apart from real income and spending:
 * they never touched an account, so they don't change Total Income or Total Expenses.
 */
export function reportTotals(transactions: Transaction[], logs: EventLog[], accounts: Account[]): ReportTotals {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const totals: ReportTotals = {
        totalIncome: 0, totalExpense: 0, totalInvestment: 0, manualTotalExpense: 0, logExpense: 0, logIncome: 0,
        totalTransferIn: 0, totalTransferOut: 0, totalCreditCardPayment: 0, totalLoanRepayment: 0,
    };
    for (const t of transactions) {
        if (isRefund(t)) {
            if (t.excludeFromBalance) totals.manualTotalExpense -= t.amount;
            else totals.totalExpense -= t.amount;
        } else if (t.type === 'income') {
            totals.totalIncome += t.amount;
        } else if (t.type === 'expense') {
            if (t.excludeFromBalance) totals.manualTotalExpense += t.amount;
            else totals.totalExpense += t.amount;
        } else if (isInvestmentTransfer(t, byId)) {
            totals.totalInvestment += t.amount;
        } else if (t.type === 'transfer') {
            totals.totalTransferIn += t.amount;
            totals.totalTransferOut += t.amount;
            const to = t.toAccountId ? byId.get(t.toAccountId) : undefined;
            if (to?.type === 'credit') totals.totalCreditCardPayment += t.amount;
            else if (to?.type === 'loan') totals.totalLoanRepayment += t.amount;
        }
    }
    for (const l of logs) {
        if (l.type === 'expense') totals.logExpense += l.amount;
        else totals.logIncome += l.amount;
    }
    for (const k of Object.keys(totals) as (keyof ReportTotals)[]) totals[k] = round2(totals[k]);
    return totals;
}

export type ChartItem = { name: string; value: number; color: string };

const PALETTE = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#82ca9d', '#ffc658', '#8dd1e1', '#a4de6c', '#d0ed57'];

/**
 * Where the money went, for the report's pie charts.
 * - Without a category filter: spending by category (expenses minus refunds; income is never a slice),
 *   plus investing, card bill payments and loan repayments (main chart only).
 * - With a category filter: that category split by account (whatever its type).
 * `manual` picks manual entries (not in balance) instead of normal ones. Slices of zero or less are left out.
 */
export function reportBreakdown(
    transactions: Transaction[], accounts: Account[], categories: Category[],
    opts: { manual?: boolean; byAccount?: boolean } = {}
): ChartItem[] {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const sums = new Map<string, number>();
    const add = (key: string, amount: number) => sums.set(key, (sums.get(key) ?? 0) + amount);

    for (const t of transactions) {
        if (!!t.excludeFromBalance !== !!opts.manual) continue;
        const signed = isRefund(t) ? -t.amount : t.amount;
        if (opts.byAccount) {
            if (t.type === 'expense' || t.type === 'income') add(byId.get(t.accountId)?.name ?? 'Deleted account', signed);
            continue;
        }
        if (t.type === 'expense' || isRefund(t)) add(t.category, signed);
        else if (!opts.manual && t.type === 'transfer') {
            if (isInvestmentTransfer(t, byId)) add('Investment', t.amount);
            else {
                const to = t.toAccountId ? byId.get(t.toAccountId) : undefined;
                if (to?.type === 'credit') add('Credit Card Payment', t.amount);
                else if (to?.type === 'loan') add('Loan Repayment', t.amount);
            }
        }
    }

    const FIXED: Record<string, string> = { Investment: '#8b5cf6', 'Credit Card Payment': '#6366f1', 'Loan Repayment': '#14b8a6' };
    return [...sums.entries()]
        .map(([name, value]) => [name, round2(value)] as const)
        .filter(([, value]) => value > 0)
        .map(([name, value], i) => {
            const color = opts.byAccount
                ? accounts.find((a) => a.name === name)?.color
                : FIXED[name] ?? categories.find((c) => c.name === name)?.color;
            return { name, value, color: color ?? PALETTE[i % PALETTE.length] };
        })
        .sort((a, b) => b.value - a.value);
}

/**
 * Each account's balance at the start of the period: today's balance with this period's and later
 * movements taken back out. A credit card opens at minus what was owed just before the period.
 */
export function openingBalances(
    accounts: Account[], transactions: Transaction[], periodStart: Date,
    cardOwed: (accountId: string, asOf: Date) => number
): Record<string, number> {
    const balances: Record<string, number> = {};
    const justBefore = new Date(periodStart.getTime() - 1);
    for (const acc of accounts) {
        if (acc.includeInNetWorth === false) continue;
        if (acc.type === 'credit') {
            balances[acc.id] = 0 - cardOwed(acc.id, justBefore); // "0 -" avoids a printed "-0"
            continue;
        }
        let change = 0;
        for (const t of transactions) {
            if (t.excludeFromBalance || new Date(t.date) < periodStart) continue;
            if (t.accountId === acc.id && t.toAccountId === acc.id) continue; // moved between its own sections
            if (t.accountId === acc.id) {
                if (t.paidOutsideApp) continue; // the money didn't leave this account
                if (t.type === 'income') change += t.amount;
                else change -= t.amount; // expense or transfer out
            } else if (t.toAccountId === acc.id && t.type === 'transfer') {
                change += t.amount;
            }
        }
        balances[acc.id] = round2((acc.type === 'loan' ? -acc.balance : acc.balance) - change);
    }
    return balances;
}

/** The month the automatic report should cover now (last month), or null if it was already done. */
export function monthToAutoReport(now: Date, lastDone?: string): { key: string; label: string; start: Date; end: Date } | null {
    const month = subMonths(now, 1);
    const key = format(month, 'yyyy-MM');
    if (lastDone && lastDone >= key) return null;
    return { key, label: format(month, 'MMMM yyyy'), start: startOfMonth(month), end: endOfMonth(month) };
}
