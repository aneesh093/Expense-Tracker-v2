import type { Account, Category, Transaction } from '../types';
import { partyKey, type CaptureRules } from './capture';
import { round2 } from './ledger';

/**
 * Reads the transactions out of a credit card statement's text. It looks for the shape every bank's
 * statement shares (a date, then a description, then an amount) instead of one bank's exact layout.
 */
export interface StatementLine {
    /** purchase: spending or a fee · refund: money given back · payment: the card's bill being paid */
    kind: 'purchase' | 'refund' | 'payment';
    amount: number;
    date: string;      // ISO; noon when the statement gives no time
    description: string;
    /** Much older than the rest of the bill: probably a row of an EMI table, not a new purchase */
    old?: boolean;
}

/** A line the person decided to add */
export interface StatementChoice {
    kind: 'purchase' | 'refund';
    amount: number;
    date: string;
    description: string;
    category: string;
    /** Use this category for the shop next time */
    remember: boolean;
}

export interface ParsedStatement {
    lines: StatementLine[];
    /** Rows that start with a date but had no amount that could be read */
    unread: string[];
    purchases: number;
    refunds: number;
    payments: number;
    /** The purchases read add up to a figure printed on the bill itself */
    confirmed: boolean;
    digits?: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE = String.raw`(?:(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})|(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ,']+(\d{4}|\d{2}))(?!\d)`;
const START = new RegExp(String.raw`^${DATE}`, 'i');
const TIME = /^[\s|,]*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\b[\s|]*/i;
// "₹" is often stored in the PDF as another letter: HDFC's comes out as "C"
const CURRENCY = String.raw`(?:₹|rs\.?|inr|[C\`])`;
const MONEY = String.raw`\d[\d,]*\.\d{2}`;
const END = new RegExp(String.raw`(?:(^|\s)([+-])\s*)?(?:(?:^|\s)${CURRENCY}\s*)?(?:(^|\s)(-))?(${MONEY})(?:\s*(cr|dr|c|d)\b\.?)?[^\w]*(?:\s[a-z])?$`, 'i');

const NOT_A_ROW = /\b(total amount due|minimum amount|amount due|payment due|due date|credit limit|cash limit|available (?:credit|cash)|statement (?:date|period)|billing (?:date|period|cycle)|opening balance|closing balance|previous balance)\b/i;
const BILL_PAYMENT = /\bpayment(?!s\b)|\b(autopay|auto debit|bppy|bbps|netbanking transfer|tele ?transfer|(?:neft|imps) (?:cr|credit|received))\b/i;
const FOREIGN = new RegExp(String.raw`\s+(?:[A-Z]{3}\s+${MONEY}|${MONEY}\s+[A-Z]{3})$`);

function readDate(m: RegExpMatchArray): Date | undefined {
    const [y, mo, d] = m[1]
        ? [m[3], Number(m[2]) - 1, Number(m[1])]
        : [m[6], MONTHS.indexOf(m[5].toLowerCase()), Number(m[4])];
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const date = new Date(year, mo, d, 12);
    return date.getMonth() === mo && date.getDate() === d ? date : undefined; // e.g. 31/02
}

function cleanDescription(raw: string): string {
    return raw
        .replace(/^[\s|]+|[\s|]+$/g, '')
        .replace(/^\d{8,}\s+/, '')                    // ICICI: serial number before the name
        .replace(FOREIGN, '')                          // the amount in the foreign currency
        .replace(/\s{2,}[+-]?\s*\d{1,6}$/, '')         // reward points column
        .replace(/\s[+-]\s*\d{1,6}$/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

type Row = { line: StatementLine } | 'unread' | null;

function readRow(text: string, now: Date): Row {
    const start = text.match(START);
    const date = start && readDate(start);
    if (!start || !date) return null;
    let rest = text.slice(start[0].length);

    const time = rest.match(TIME);
    if (time) {
        const pm = time[4]?.toLowerCase();
        const h = Number(time[1]) % (pm ? 12 : 24) + (pm === 'pm' ? 12 : 0);
        date.setHours(h, Number(time[2]), Number(time[3] ?? 0));
        rest = rest.slice(time[0].length);
    }
    rest = rest.trimStart().replace(START, '');        // a second date: when it was posted
    if (NOT_A_ROW.test(rest)) return null;

    const end = rest.match(END);
    if (!end) return /[a-z]{3}/i.test(rest) ? 'unread' : null;
    const description = cleanDescription(rest.slice(0, end.index));
    if (!/[a-z]{2}/i.test(description) || /^to\b/i.test(description)) return null; // a period or a row of figures
    const amount = parseFloat(end[5].replace(/,/g, ''));
    if (!(amount > 0) || date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) return null;

    const mark = end[6]?.toLowerCase();
    const credit = mark ? mark.startsWith('c') : !!end[2] || !!end[4];
    const kind = !credit ? 'purchase' : BILL_PAYMENT.test(description) ? 'payment' : 'refund';
    return { line: { kind, amount, date: date.toISOString(), description } };
}

const DAY = 24 * 60 * 60 * 1000;

export function parseStatement(textLines: string[], now = new Date()): ParsedStatement {
    const lines: StatementLine[] = [];
    const unread: string[] = [];
    const printed = new Set<number>(); // figures outside the transaction rows, e.g. the bill's totals
    for (let i = 0; i < textLines.length; i++) {
        let row = readRow(textLines[i], now);
        // A long description can push the amount onto the next line
        if (row === 'unread' && textLines[i + 1] && !START.test(textLines[i + 1])) {
            const joined = readRow(`${textLines[i]} ${textLines[i + 1]}`, now);
            if (joined && joined !== 'unread') { row = joined; i++; }
        }
        if (row === 'unread') unread.push(textLines[i]);
        else if (row) lines.push(row.line);
        else for (const m of textLines[i].matchAll(new RegExp(MONEY, 'g'))) printed.add(parseFloat(m[0].replace(/,/g, '')));
    }

    const newest = Math.max(0, ...lines.map((l) => new Date(l.date).getTime()));
    for (const l of lines) if (newest - new Date(l.date).getTime() > 45 * DAY) l.old = true;

    const sum = (kind: StatementLine['kind']) => round2(lines.filter((l) => l.kind === kind && !l.old).reduce((s, l) => s + l.amount, 0));
    const purchases = sum('purchase');
    return {
        lines, unread, purchases,
        refunds: sum('refund'),
        payments: sum('payment'),
        confirmed: purchases > 0 && printed.has(purchases),
        digits: textLines.join('\n').match(/(?:[x*•]{2,}[\s-]*)+(\d{4})\b/i)?.[1],
    };
}

/**
 * Which lines are already in the app: same card, amount and direction, within 3 days (banks often print
 * the date a purchase was processed). Each entry accounts for one line only, so two equal purchases
 * with one recorded leave the other to add.
 */
export function matchRecorded(lines: StatementLine[], transactions: Transaction[], cardId: string): (Transaction | undefined)[] {
    const candidates: { line: number; t: Transaction; apart: number }[] = [];
    lines.forEach((l, line) => {
        const at = new Date(l.date).getTime();
        for (const t of transactions) {
            if (Math.abs(t.amount - l.amount) > 0.005) continue;
            const sameWay = l.kind === 'purchase'
                ? t.accountId === cardId && t.type !== 'income'
                : (t.type === 'income' && t.accountId === cardId) || (t.type === 'transfer' && t.toAccountId === cardId);
            const apart = Math.abs(new Date(t.date).getTime() - at);
            if (sameWay && apart <= 3 * DAY) candidates.push({ line, t, apart });
        }
    });
    const found: (Transaction | undefined)[] = lines.map(() => undefined);
    const used = new Set<string>();
    for (const c of candidates.sort((a, b) => a.apart - b.apart)) {
        if (found[c.line] || used.has(c.t.id)) continue;
        found[c.line] = c.t;
        used.add(c.t.id);
    }
    return found;
}

/** The category chosen before for this shop, or undefined. Refunds use expense categories too. */
export function learnedCategory(description: string, categories: Category[], rules: CaptureRules): string | undefined {
    const known = (name?: string) => (name && categories.some((c) => c.type === 'expense' && c.name === name) ? name : undefined);
    const key = partyKey(description);
    const exact = known(rules.categories[`expense:${key}`]);
    if (exact) return exact;
    // A statement adds the city or a code to the name: "SWIGGY BANGALORE" for "Swiggy". The longest match wins.
    return Object.entries(rules.categories)
        .filter(([k]) => k.startsWith('expense:'))
        .map(([k, name]) => [k.slice('expense:'.length), name] as const)
        .filter(([party]) => party.length >= 4 && ` ${key} `.includes(` ${party} `))
        .sort((a, b) => b[0].length - a[0].length)
        .map(([, name]) => known(name))
        .find(Boolean);
}

/** Another card this statement seems to belong to, going by the last 4 digits printed on it. */
export function otherCard(digits: string | undefined, card: Account, accounts: Account[]): Account | undefined {
    if (!digits) return undefined;
    const has = (a: Account) => a.name.includes(digits) || !!a.accountNumber?.replace(/\s/g, '').endsWith(digits);
    return has(card) ? undefined : accounts.find((a) => a.id !== card.id && a.type === 'credit' && has(a));
}
