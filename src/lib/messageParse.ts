/**
 * Read a payment out of a bank SMS, a UPI app notification (GPay, PhonePe, Paytm) or a bank email.
 * Works on wording, not on one bank's exact layout, so small changes in a bank's text still read.
 * Returns null for anything that isn't a completed payment (OTPs, bill reminders, requests, offers).
 */

export interface ParsedMessage {
    amount: number;
    kind: 'expense' | 'income';
    /** Last digits of the account or card the message names */
    digits?: string;
    via: 'card' | 'account' | 'app';
    /** Merchant, payee or payer */
    party?: string;
    /** When the message says it happened (ISO); absent if it doesn't say */
    date?: string;
    /** UPI / bank reference number, used to spot the same payment twice */
    ref?: string;
    bank?: string;
    /** A payment received ON a credit card (paying its bill), not spending */
    cardBillPayment?: boolean;
}

const NOT_A_PAYMENT = [
    /\b(otp|one[- ]time password|verification code)\b/i,
    /\b(is due|due date|due on|due by|total due|min(?:imum)? due|(?:min(?:imum)?|total) (?:amt|amount) due|statement (?:for|generated|is ready|has been))\b/i,
    /\b(will be (?:debited|deducted|charged)|scheduled for|has requested|is requesting|requested (?:money|rs|₹|inr)|collect request|request of)\b/i,
    /\b(failed|declined|unsuccessful|could not be processed|not been processed)\b/i,
    /\b(pre-?approved|eligible for|apply now|congratulations|voucher|win\b|offer)\b/i,
];

const MONEY = /(?:₹|\brs\.?|\binr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
const BALANCE_BEFORE = /(bal|balance|limit|avl|avbl|avlbl|available|amt)[\s:.-]*(?:is)?[\s:.-]*$/i;

const DEBIT = /\b(debited|spent|sent|paid|withdrawn|transferred from|purchase|using your|debit)\b/i;
const CREDIT = /\b(credited|received|deposited|refund(?:ed)?|reversed|reversal)\b/i;

const BANKS: [RegExp, string][] = [
    [/\bhdfc\b/i, 'HDFC'], [/\bicici\b/i, 'ICICI'], [/bank of baroda|\bbob\b|baroda/i, 'BOB'],
    [/\bsbi\b|state bank/i, 'SBI'], [/\baxis\b/i, 'Axis'], [/\bkotak\b/i, 'Kotak'], [/\bidfc\b/i, 'IDFC'],
    [/\byes bank\b/i, 'Yes'], [/\bindusind\b/i, 'IndusInd'], [/\bfederal\b/i, 'Federal'],
    [/\bcanara\b/i, 'Canara'], [/\bpnb\b|punjab national/i, 'PNB'], [/\bunion bank\b/i, 'Union'],
    [/\bau (?:small finance )?bank\b/i, 'AU'], [/\bamex\b|american express/i, 'Amex'],
    [/\bsbi card\b/i, 'SBI'], [/\bonecard\b/i, 'OneCard'],
];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

function findAmount(text: string): number | undefined {
    for (const m of text.matchAll(MONEY)) {
        if (BALANCE_BEFORE.test(text.slice(Math.max(0, m.index! - 25), m.index))) continue;
        const value = parseFloat(m[1].replace(/,/g, ''));
        if (Number.isFinite(value) && value > 0) return value;
    }
    return undefined;
}

function findKind(text: string): ParsedMessage['kind'] | undefined {
    if (/\b(paid|sent) you\b/i.test(text)) return 'income';
    const d = text.search(DEBIT);
    const c = text.search(CREDIT);
    if (d < 0 && c < 0) return undefined;
    if (c < 0) return 'expense';
    if (d < 0) return 'income';
    return d < c ? 'expense' : 'income';
}

const ENDING = String.raw`(?:\s*(?:no\.?|number))?(?:\s*ending(?:\s*(?:in|with))?)?[\s:.\-]*(?:[xX*.]+\s*)?`;
const CARD_DIGITS = new RegExp(String.raw`\bcard\b${ENDING}(\d{4})\b`, 'i');
const ACCOUNT_DIGITS = new RegExp(String.raw`\b(?:a\/c|acct|account)\b\.?${ENDING}(\d{3,6})\b`, 'i');

function findDigits(text: string): { digits?: string; via: ParsedMessage['via'] } {
    const card = text.match(CARD_DIGITS);
    const account = text.match(ACCOUNT_DIGITS);
    if (card && (!account || card.index! <= account.index!)) return { digits: card[1], via: 'card' };
    if (account) return { digits: account[1].slice(-4), via: 'account' };
    return { via: /\bcard\b/i.test(text) ? 'card' : 'app' };
}

/** "UPI-4345...-RAVI KUMAR-ravi@okaxis" or "UPI/P2M/1234/SWIGGY": the first part that is a name. */
function nameFromUpiChain(value: string): string | undefined {
    const parts = value.split(/[-/]/).map((p) => p.trim());
    return parts.find((p) => /[a-z]{2}/i.test(p) && !/^(upi|p2m|p2a|dr|cr|imps|neft|rtgs|vpa)$/i.test(p) && !p.includes('@'));
}

function cleanParty(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    let p = raw.replace(/^(?:vpa|mr\.?|ms\.?|m\/s\.?)\s+/i, '').replace(/[.,;:\s]+$/, '').trim();
    if (/^upi[-/]/i.test(p)) p = nameFromUpiChain(p) ?? '';
    if (!p || /^[\d\s/\-*x.]+$/i.test(p)) return undefined;              // only numbers
    if (/^(?:a\/c|acct|account|your|card|bank|hdfc|icici)\b/i.test(p)) return undefined;
    return p.length > 40 ? p.slice(0, 40).trim() : p;
}

const STOP = String.raw`(?=\s+on\b|\s+ref\b|\s+avl|\s+avbl|\s+bal\b|\s+total\b|\s+upi\b|\s+info\b|\s+not you|\s+-\s|\.\s|\.$|;|,|\(|$)`;
const EXPENSE_PARTY = [
    /;\s*([^;]+?)\s+credited\b/i,                                    // ICICI: "debited ...; SWIGGY credited"
    /\d{1,2}-[a-z]{3}-\d{2,4}\s+on\s+(.+?)(?=\.\s|\.$|;|\s+avl|$)/i, // ICICI card: "on 14-Dec-26 on AMAZON."
    new RegExp(String.raw`\bat\s+(.+?)${STOP}`, 'i'),
    new RegExp(String.raw`\bto[:\s]+(.+?)${STOP}`, 'gi'),
    /\binfo[:\s]+(\S+)/i,
];
const INCOME_PARTY = [
    /^(.+?)\s+(?:has\s+)?(?:paid|sent)\s+you\b/i,
    new RegExp(String.raw`\bfrom\s+(.+?)${STOP}`, 'gi'),
    new RegExp(String.raw`\bby\s+(.+?)${STOP}`, 'gi'),
    /\binfo[:\s]+(\S+)/i,
];

function findParty(text: string, kind: ParsedMessage['kind']): string | undefined {
    for (const pattern of kind === 'expense' ? EXPENSE_PARTY : INCOME_PARTY) {
        const matches = pattern.global ? [...text.matchAll(pattern)] : [text.match(pattern)].filter(Boolean) as RegExpMatchArray[];
        for (const m of matches) {
            const party = cleanParty(m[1]);
            if (party) return party;
        }
    }
    const chain = text.match(/\bupi(?:[-/][^-/;]+){1,6}/i);
    const fromChain = chain ? nameFromUpiChain(chain[0]) : undefined;
    if (fromChain) return cleanParty(fromChain);
    return text.match(/\b([a-z0-9._-]+@[a-z]{2,})\b/i)?.[1];
}

function findRef(text: string): string | undefined {
    return text.match(/\b(?:upi(?:\s*ref(?:erence)?)?(?:\s*no\.?)?|ref(?:erence)?(?:\s*no\.?)?|rrn|txn\s*id|utr)[\s:\-/#.]*(\d{9,14})\b/i)?.[1];
}

/** The date (and time, if given) the message names. Ignored if it's in the future or long ago. */
function findDate(text: string, now: Date): string | undefined {
    let y: number | undefined, mo: number | undefined, d: number | undefined;
    let m: RegExpMatchArray | null;
    if ((m = text.match(/\b(\d{4})-(\d{2})-(\d{2})/))) [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
    else if ((m = text.match(/\b(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ,]+(\d{4}|\d{2})\b/i)) && MONTHS.includes(m[2].toLowerCase())) {
        [y, mo, d] = [fullYear(m[3]), MONTHS.indexOf(m[2].toLowerCase()), Number(m[1])];
    } else if ((m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/))) [y, mo, d] = [fullYear(m[3]), Number(m[2]) - 1, Number(m[1])];
    if (y === undefined || mo === undefined || d === undefined) return undefined;

    const after = text.slice(m!.index! + m![0].length, m!.index! + m![0].length + 12);
    const t = after.match(/^[\s:,T-]*(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
    const date = new Date(y, mo, d, 12);
    if (date.getMonth() !== mo || date.getDate() !== d) return undefined; // e.g. 31/02
    const sameDay = date.toDateString() === now.toDateString();
    if (t) {
        let h = Number(t[1]);
        if (t[4]?.toLowerCase() === 'pm' && h < 12) h += 12;
        if (t[4]?.toLowerCase() === 'am' && h === 12) h = 0;
        date.setHours(h, Number(t[2]), Number(t[3] ?? 0), 0);
    } else if (sameDay) {
        return undefined; // today with no time: the time it arrived is closer
    }
    const age = now.getTime() - date.getTime();
    if (age < -60 * 60 * 1000 || age > 60 * 24 * 60 * 60 * 1000) return undefined;
    return date.toISOString();
}

export function parseMessage(input: string, now = new Date()): ParsedMessage | null {
    const text = input.replace(/\s+/g, ' ').trim();
    if (!text || NOT_A_PAYMENT.some((r) => r.test(text))) return null;
    const amount = findAmount(text);
    const kind = findKind(text);
    if (amount === undefined || !kind) return null;

    const { digits, via } = findDigits(text);
    const cardBillPayment = kind === 'income' && via === 'card' && /\bpayment\b/i.test(text);
    return {
        amount: Math.round(amount * 100) / 100,
        kind,
        digits,
        via,
        party: findParty(text, kind),
        date: findDate(text, now),
        ref: findRef(text),
        bank: BANKS.find(([r]) => r.test(text))?.[1],
        ...(cardBillPayment ? { cardBillPayment } : {}),
    };
}
