import { differenceInCalendarDays, endOfDay, endOfMonth, format, parseISO, subMonths } from 'date-fns';
import type { Account, InvestmentLog, Transaction } from '../types';
import { round2 } from './ledger';

/**
 * Market value of investments.
 *
 * "Invested" is the account's balance: the money actually moved in and out (what reports count).
 * "Value" is what it's worth: invested + gain. The gain comes from the value updates you record
 * (investment logs). Money added after an update (a SIP, say) is added on top of the last known gain,
 * so net worth doesn't drop back to "invested" between updates.
 *
 * Log meanings, oldest first:
 * - 'value':  the account was worth `amount` on that date (gain = amount - invested then)
 * - 'profit': older entries; `amount` is added to the running gain
 * Accounts with no logs fall back to the older "Current Amount" field, if it was filled in.
 */

/** Types whose value moves with the market: they're prompted for updates. */
export const MARKET_TYPES: Account['type'][] = ['stock', 'mutual-fund'];
/** Values older than this get a reminder. */
export const STALE_DAYS = 7;

/** Accounts that can have a market value recorded. */
export const canBeValued = (a: Account) =>
    MARKET_TYPES.includes(a.type) || ['land', 'insurance', 'fixed-deposit'].includes(a.type) || a.group === 'investment' || !!a.logsRequired;

const logTime = (l: InvestmentLog) => endOfDay(parseISO(l.date.slice(0, 10))).getTime();

/** What had been invested in the account by the end of `date`: today's balance less later movements. */
export function investedAt(account: Account, transactions: Transaction[], date: Date): number {
    let later = 0;
    const t0 = date.getTime();
    for (const t of transactions) {
        if (t.excludeFromBalance || new Date(t.date).getTime() <= t0) continue;
        if (t.accountId === account.id && t.toAccountId === account.id) continue; // between its own sections
        if (t.accountId === account.id) later += t.type === 'income' ? t.amount : -t.amount;
        else if (t.toAccountId === account.id && t.type === 'transfer') later += t.amount;
    }
    return round2(account.balance - later);
}

export interface Valuation {
    invested: number;
    value: number;
    gain: number;
    gainPct?: number;          // gain as a share of invested, when invested > 0
    asOf?: string;             // yyyy-MM-dd of the last update; missing for the older field or no update
    source: 'update' | 'legacy' | 'none';
    daysOld?: number;
    stale: boolean;            // a market account with no update, or an update older than STALE_DAYS
}

/** The gain known at `date` from the logs up to then, or undefined when there are none. */
function gainAt(account: Account, transactions: Transaction[], logs: InvestmentLog[], date: Date) {
    const upTo = logs
        .filter((l) => l.accountId === account.id && logTime(l) <= endOfDay(date).getTime())
        .sort((a, b) => logTime(a) - logTime(b));
    if (!upTo.length) return undefined;
    let gain = 0;
    for (const l of upTo) {
        gain = l.type === 'value' ? l.amount - investedAt(account, transactions, new Date(logTime(l))) : gain + l.amount;
    }
    return { gain, last: upTo[upTo.length - 1] };
}

export function valueAccount(account: Account, transactions: Transaction[], logs: InvestmentLog[], now = new Date()): Valuation {
    const invested = round2(account.balance);
    const known = gainAt(account, transactions, logs, now);
    let gain = 0;
    let source: Valuation['source'] = 'none';
    let asOf: string | undefined;
    if (known) {
        gain = known.gain;
        source = 'update';
        asOf = known.last.date.slice(0, 10);
    } else if (account.currentAmount !== undefined && MARKET_TYPES.includes(account.type)) {
        gain = account.currentAmount - invested;
        source = 'legacy';
    }
    gain = round2(gain);
    const daysOld = asOf ? differenceInCalendarDays(now, parseISO(asOf)) : undefined;
    const tracked = MARKET_TYPES.includes(account.type) || source === 'update';
    return {
        invested,
        value: round2(invested + gain),
        gain,
        gainPct: invested > 0 && source !== 'none' ? (gain / invested) * 100 : undefined,
        asOf,
        source,
        daysOld,
        stale: tracked && (daysOld === undefined || daysOld > STALE_DAYS),
    };
}

/** Valuations of every account that can be valued, by account id. */
export function valueAccounts(accounts: Account[], transactions: Transaction[], logs: InvestmentLog[], now = new Date()) {
    const map = new Map<string, Valuation>();
    for (const a of accounts) if (canBeValued(a)) map.set(a.id, valueAccount(a, transactions, logs, now));
    return map;
}

/** The balance to show and count for an account: market value for investments, else its balance. */
export const shownValue = (account: Account, valuations: Map<string, Valuation>) => valuations.get(account.id)?.value ?? account.balance;

export interface HistoryPoint { key: string; label: string; invested: number; value: number }

/**
 * Invested and market value at each month end, for the last `months` months (the current month ends today).
 * Months before an account's first update count it at invested (no gain known yet).
 */
export function valueHistory(accounts: Account[], transactions: Transaction[], logs: InvestmentLog[], months = 12, now = new Date()): HistoryPoint[] {
    const points: HistoryPoint[] = [];
    for (let i = months - 1; i >= 0; i--) {
        const date = i === 0 ? now : endOfMonth(subMonths(now, i));
        let invested = 0;
        let value = 0;
        for (const a of accounts) {
            if (i === 0) {
                // Today matches the figures shown elsewhere (including the older Current Amount field)
                const v = valueAccount(a, transactions, logs, now);
                invested += v.invested;
                value += v.value;
                continue;
            }
            const inv = investedAt(a, transactions, date);
            const g = gainAt(a, transactions, logs, date)?.gain ?? 0;
            invested += inv;
            value += inv + g;
        }
        points.push({ key: format(date, 'yyyy-MM'), label: format(date, 'MMM yy'), invested: round2(invested), value: round2(value) });
    }
    return points;
}
