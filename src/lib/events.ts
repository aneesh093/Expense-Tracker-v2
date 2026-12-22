import { endOfDay, format, parseISO, startOfDay, differenceInCalendarDays, subMonths } from 'date-fns';
import type { Account, Event, EventKind, EventLog, EventPlan, Transaction } from '../types';
import { round2 } from './ledger';

/**
 * Event calculations, kept pure so they can be unit-tested and shared by the list and details screens.
 */

export const getEventKind = (event: Event, plans: EventPlan[]): EventKind => {
    if (event.kind) return event.kind;
    return plans.some((p) => p.eventId === event.id) ? 'budget' : 'tracker';
};

export type EventStatus = 'active' | 'upcoming' | 'past';

/** An event with no end date stays active (an ongoing tracker). */
export const getEventStatus = (event: Event, now = new Date()): EventStatus => {
    if (startOfDay(parseISO(event.startDate)) > now) return 'upcoming';
    if (event.endDate && endOfDay(parseISO(event.endDate)) < now) return 'past';
    return 'active';
};

const monthKey = (d: Date) => format(d, 'yyyy-MM');
const monthLabel = (key: string) => format(parseISO(`${key}-01`), 'MMM yyyy');

// ---------------------------------------------------------------------------
// Trackers and budgets: entries tagged to the event (transactions + manual logs)
// ---------------------------------------------------------------------------

export interface EventEntry {
    id: string;
    source: 'transaction' | 'log';
    type: 'expense' | 'income';
    amount: number;
    date: string;
    title: string;
    category?: string;
    hasBill?: boolean;
}

export interface EventTotals {
    entries: EventEntry[];           // newest first
    spent: number;                   // expenses
    received: number;                // income / money received back
    net: number;                     // spent - received (your cost)
    thisMonthSpent: number;
    lastMonthSpent: number;
    byMonth: { key: string; label: string; spent: number; received: number }[];   // newest first
    byCategory: { name: string; amount: number }[];                                 // largest first
    // Budget (only when the event has one)
    budget?: number;
    budgetBasis: 'net' | 'gross';
    compared: number;                // the figure checked against the budget
    remaining?: number;              // budget - compared (negative = over)
    usedPct?: number;
    daysLeft?: number;               // while the event is running and has an end date
    perDayLeft?: number;             // remaining / daysLeft, when there's money left
}

export function computeEventTotals(
    event: Event,
    transactions: Transaction[],
    logs: EventLog[],
    plans: EventPlan[],
    now = new Date()
): EventTotals {
    // Transfers tagged to an event (e.g. topping up a travel card) aren't spending, so they're left out
    const entries: EventEntry[] = [
        ...transactions
            .filter((t) => t.eventId === event.id && (t.type === 'expense' || t.type === 'income'))
            .map((t): EventEntry => ({
                id: t.id, source: 'transaction', type: t.type as 'expense' | 'income', amount: t.amount, date: t.date,
                title: t.note || t.category, category: t.category, hasBill: !!(t.hasBill || t.billImage),
            })),
        ...logs
            .filter((l) => l.eventId === event.id)
            .map((l): EventEntry => ({
                id: l.id, source: 'log', type: l.type, amount: l.amount, date: l.date, title: l.description, category: 'Manual logs',
            })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const thisMonth = monthKey(now);
    const lastMonth = monthKey(subMonths(now, 1));
    let spent = 0, received = 0, thisMonthSpent = 0, lastMonthSpent = 0;
    const months = new Map<string, { spent: number; received: number }>();
    const categories = new Map<string, number>();

    for (const e of entries) {
        const key = monthKey(new Date(e.date));
        const m = months.get(key) ?? { spent: 0, received: 0 };
        if (e.type === 'expense') {
            spent += e.amount;
            m.spent += e.amount;
            if (key === thisMonth) thisMonthSpent += e.amount;
            if (key === lastMonth) lastMonthSpent += e.amount;
            const cat = e.category || 'Uncategorized';
            categories.set(cat, (categories.get(cat) ?? 0) + e.amount);
        } else {
            received += e.amount;
            m.received += e.amount;
        }
        months.set(key, m);
    }

    const planned = plans.filter((p) => p.eventId === event.id).reduce((s, p) => s + p.amount, 0);
    const budget = event.budget && event.budget > 0 ? event.budget : planned > 0 ? planned : undefined;
    const budgetBasis = event.budgetBasis ?? 'net';
    const net = round2(spent - received);
    const compared = budgetBasis === 'net' ? net : round2(spent);

    const totals: EventTotals = {
        entries,
        spent: round2(spent),
        received: round2(received),
        net,
        thisMonthSpent: round2(thisMonthSpent),
        lastMonthSpent: round2(lastMonthSpent),
        byMonth: [...months.entries()]
            .sort((a, b) => b[0].localeCompare(a[0]))
            .map(([key, v]) => ({ key, label: monthLabel(key), spent: round2(v.spent), received: round2(v.received) })),
        byCategory: [...categories.entries()]
            .map(([name, amount]) => ({ name, amount: round2(amount) }))
            .sort((a, b) => b.amount - a.amount),
        budgetBasis,
        compared,
    };

    if (budget !== undefined) {
        totals.budget = round2(budget);
        totals.remaining = round2(budget - compared);
        totals.usedPct = budget > 0 ? (compared / budget) * 100 : undefined;
        if (event.endDate && getEventStatus(event, now) === 'active') {
            totals.daysLeft = differenceInCalendarDays(endOfDay(parseISO(event.endDate)), now) + 1;
            if (totals.remaining > 0 && totals.daysLeft > 0) totals.perDayLeft = round2(totals.remaining / totals.daysLeft);
        }
    }
    return totals;
}

// ---------------------------------------------------------------------------
// Monthly summaries: built from rules, nothing has to be tagged
// ---------------------------------------------------------------------------

export interface SummaryPeriod {
    key: string;                  // yyyy-MM the entry counts for
    label: string;                // "Nov 2026"
    total: number;
    count: number;
    items: { key: string; label: string; amount: number; count: number }[];   // per card / category, largest first
    transactionIds: string[];
}

export interface SummaryResult {
    periods: SummaryPeriod[];     // newest first
    total: number;
    averagePerMonth: number;
    latest?: SummaryPeriod;
}

/** Which transactions a summary rule picks up, and how each is grouped (card or category). */
export function summaryMatch(event: Event, accounts: Account[]) {
    const rule = event.summaryRule;
    const cardIds = new Set(accounts.filter((a) => a.type === 'credit').map((a) => a.id));
    const chosenCards = rule?.accountIds?.length ? new Set(rule.accountIds) : cardIds;
    const chosenCategories = new Set(rule?.categoryNames ?? []);
    const nameOf = (id?: string) => accounts.find((a) => a.id === id)?.name ?? 'Deleted account';

    return (t: Transaction): { key: string; label: string } | null => {
        if (!rule || t.excludeFromBalance) return null;
        if (rule.source === 'card-payments') {
            // A payment INTO a credit card, counted as a bill payment (same rule as the card's billed amount)
            if (t.type !== 'transfer' || !t.toAccountId || !cardIds.has(t.toAccountId)) return null;
            if (!chosenCards.has(t.toAccountId) || t.isBillPayment === false) return null;
            return { key: t.toAccountId, label: nameOf(t.toAccountId) };
        }
        if (t.type !== 'expense' || !chosenCategories.has(t.category)) return null;
        return { key: t.category, label: t.category };
    };
}

export function computeSummary(event: Event, transactions: Transaction[], accounts: Account[]): SummaryResult {
    const match = summaryMatch(event, accounts);
    const from = startOfDay(parseISO(event.startDate));
    const to = event.endDate ? endOfDay(parseISO(event.endDate)) : undefined;
    const shift = event.summaryRule?.previousMonth ? 1 : 0;

    type Bucket = { total: number; count: number; items: Map<string, { label: string; amount: number; count: number }>; ids: string[] };
    const periods = new Map<string, Bucket>();
    for (const t of transactions) {
        const group = match(t);
        if (!group) continue;
        const date = new Date(t.date);
        if (date < from || (to && date > to)) continue;
        const key = monthKey(subMonths(date, shift));
        const p: Bucket = periods.get(key) ?? { total: 0, count: 0, items: new Map(), ids: [] };
        p.total += t.amount;
        p.count += 1;
        p.ids.push(t.id);
        const item = p.items.get(group.key) ?? { label: group.label, amount: 0, count: 0 };
        item.amount += t.amount;
        item.count += 1;
        p.items.set(group.key, item);
        periods.set(key, p);
    }

    const list: SummaryPeriod[] = [...periods.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([key, p]) => ({
            key,
            label: monthLabel(key),
            total: round2(p.total),
            count: p.count,
            items: [...p.items.entries()]
                .map(([k, v]) => ({ key: k, label: v.label, amount: round2(v.amount), count: v.count }))
                .sort((a, b) => b.amount - a.amount),
            transactionIds: p.ids,
        }));
    const total = round2(list.reduce((s, p) => s + p.total, 0));
    return {
        periods: list,
        total,
        averagePerMonth: list.length ? round2(total / list.length) : 0,
        latest: list[0],
    };
}

/** Plain-language description of a summary rule, e.g. "Bill payments to all credit cards, counted as the previous month". */
export function describeSummaryRule(event: Event, accounts: Account[]): string {
    const rule = event.summaryRule;
    if (!rule) return 'No rule set';
    let what: string;
    if (rule.source === 'card-payments') {
        const names = (rule.accountIds ?? []).map((id) => accounts.find((a) => a.id === id)?.name).filter(Boolean);
        what = `Bill payments to ${names.length ? names.join(', ') : 'all credit cards'}`;
    } else {
        what = `Spending in ${(rule.categoryNames ?? []).join(', ') || 'no categories'}`;
    }
    return rule.previousMonth ? `${what}, counted as the previous month` : what;
}

/** This month's spend against last month's: the difference and, when last month had any, the % change. */
export function monthChange(thisMonth: number, lastMonth: number): { diff: number; pct?: number } {
    const diff = round2(thisMonth - lastMonth);
    return lastMonth > 0 ? { diff, pct: Math.round((diff / lastMonth) * 100) } : { diff };
}
