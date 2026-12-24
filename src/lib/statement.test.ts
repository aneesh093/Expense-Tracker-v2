import { describe, it, expect } from 'vitest';
import { jsPDF } from 'jspdf';
import { learnedCategory, matchRecorded, otherCard, parseStatement } from './statement';
import { joinPieces, readPdfLines } from './statementPdf';
import type { Account, Category, Transaction } from '../types';

// Made-up statements, in the layouts banks use
const now = new Date(2026, 11, 24);
const short = (lines: string[]) => parseStatement(lines, now).lines.map((l) => [l.kind, l.amount, l.description, new Date(l.date).getDate()]);

describe('parseStatement', () => {
    it('HDFC (new): time, reward points, "C" for ₹, "+" for money in', () => {
        const s = parseStatement([
            'Credit Card No. 4893XXXXXXXX1234',
            'Billing Period   16 Nov, 2026 - 15 Dec, 2026',
            'TOTAL AMOUNT DUE   C1,749.50',
            '18/11/2026| 13:45   SWIGGY BANGALORE   + 12   C 450.50   l',
            '20/11/2026| 09:05   AMAZON PAY INDIA   C 1,299.00   l',
            '02/12/2026| 18:20   CREDIT CARD PAYMENTNet Banking   + C 5,000.00   l',
            '02/12/2026| 18:20   CC PAYMENT BBPS   + C 5,000.00   l',
            '05/12/2026| 11:00   MYNTRA   + C 799.00   l',
        ], now);
        expect(s.lines.map((l) => [l.kind, l.amount, l.description])).toEqual([
            ['purchase', 450.5, 'SWIGGY BANGALORE'], ['purchase', 1299, 'AMAZON PAY INDIA'],
            ['payment', 5000, 'CREDIT CARD PAYMENTNet Banking'], ['payment', 5000, 'CC PAYMENT BBPS'], ['refund', 799, 'MYNTRA'],
        ]);
        expect(new Date(s.lines[0].date).getHours()).toBe(13);
        expect(s).toMatchObject({ digits: '1234', purchases: 1749.5, confirmed: true, unread: [] });
    });

    it('HDFC (old) and ICICI: serial numbers, points, foreign amounts, Cr', () => {
        expect(short([
            '12/11/2026 10:22:31   ZOMATO NEW DELHI   40   1,234.00',
            '13/11/2026   AUTOPAY THANK YOU   9,000.00 Cr',
            '14/11/2026   11223344556   IND*AMAZON HTTP://WWW.AM IN   12   649.00',
            '15/11/2026   11223344557   OPENAI SAN FRANCISCO US   35   20.00 USD   1,780.55',
            '16/11/2026   11223344558   FLIPKART INTERNET   -10   500.00 CR',
        ])).toEqual([
            ['purchase', 1234, 'ZOMATO NEW DELHI', 12], ['payment', 9000, 'AUTOPAY THANK YOU', 13],
            ['purchase', 649, 'IND*AMAZON HTTP://WWW.AM IN', 14], ['purchase', 1780.55, 'OPENAI SAN FRANCISCO US', 15],
            ['refund', 500, 'FLIPKART INTERNET', 16],
        ]);
    });

    it('BOB, SBI and others: DR/CR, D/C, month names, posting date', () => {
        expect(short([
            '12/11/2026   13/11/2026   IRCTC MUMBAI   850.00 DR',
            '13 Nov 26   BIG BAZAAR KOCHI   2,150.75 D',
            '14 Nov 26   PAYMENT RECEIVED 000ABC   3,000.00 C',
            '15-Nov-2026   FUEL SURCHARGE WAIVER   10.00 Cr',
            '16/11/2026   IGST @18%   ₹ 36.00',
        ])).toEqual([
            ['purchase', 850, 'IRCTC MUMBAI', 12], ['purchase', 2150.75, 'BIG BAZAAR KOCHI', 13],
            ['payment', 3000, 'PAYMENT RECEIVED 000ABC', 14], ['refund', 10, 'FUEL SURCHARGE WAIVER', 15], ['purchase', 36, 'IGST @18%', 16],
        ]);
    });

    it('leaves out summary rows, and joins an amount pushed to the next line', () => {
        const s = parseStatement([
            '05/01/2027   12,345.00   620.00',
            '15/12/2026   Payment Due Date   12,345.00',
            '16/11/2026 To 15/12/2026   100.00',
            '18/11/2026   VERY LONG SHOP NAME PRIVATE LIMITED',
            'BENGALURU   999.00',
            '19/11/2026   SHOP WITHOUT AMOUNT',
        ], now);
        expect(s.lines).toHaveLength(1);
        expect(s.lines[0]).toMatchObject({ amount: 999, description: 'VERY LONG SHOP NAME PRIVATE LIMITED BENGALURU' });
        expect(s.unread).toEqual(['19/11/2026   SHOP WITHOUT AMOUNT']);
        expect(s.confirmed).toBe(false);
    });

    it('marks rows much older than the bill and keeps them out of the total', () => {
        const s = parseStatement(['10/12/2026   SHOP   100.00', '01/06/2026   PHONE EMI PLAN   30,000.00'], now);
        expect(s.lines.map((l) => !!l.old)).toEqual([false, true]);
        expect(s.purchases).toBe(100);
    });
});

describe('matchRecorded', () => {
    const t = (id: string, amount: number, day: number, extra: Partial<Transaction> = {}) =>
        ({ id, amount, type: 'expense', accountId: 'card', category: 'Food', date: new Date(2026, 10, day, 10).toISOString(), ...extra }) as Transaction;
    const { lines } = parseStatement(['18/11/2026   CAFE   50.00', '18/11/2026   CAFE   50.00', '20/11/2026   PAYMENT   900.00 CR'], now);

    it('uses each recorded entry for one line only', () => {
        expect(matchRecorded(lines, [t('a', 50, 17)], 'card').map((m) => m?.id)).toEqual(['a', undefined, undefined]);
    });
    it('ignores other cards, far dates and the wrong direction; finds bill payments', () => {
        const others = [t('b', 50, 18, { accountId: 'other' }), t('c', 50, 10), t('d', 50, 18, { type: 'income' }), t('e', 900, 19, { type: 'transfer', accountId: 'bank', toAccountId: 'card' })];
        expect(matchRecorded(lines, others, 'card').map((m) => m?.id)).toEqual([undefined, undefined, 'e']);
    });
});

describe('learnedCategory and otherCard', () => {
    const categories = [{ id: '1', name: 'Food', type: 'expense' }, { id: '2', name: 'Shopping', type: 'expense' }] as Category[];
    it('finds a shop inside the longer statement name, on whole words', () => {
        const rules = { accounts: {}, categories: { 'expense:swiggy': 'Food', 'expense:swiggy instamart': 'Shopping', 'expense:gone': 'Deleted' } };
        expect(learnedCategory('SWIGGY BANGALORE', categories, rules)).toBe('Food');
        expect(learnedCategory('Swiggy Instamart BLR', categories, rules)).toBe('Shopping');
        expect(learnedCategory('SWIGGYX', categories, rules)).toBeUndefined();
        expect(learnedCategory('GONE', categories, rules)).toBeUndefined();
    });
    it('notices a bill that belongs to another card', () => {
        const a = { id: 'a', name: 'HDFC 1234', type: 'credit' } as Account, b = { id: 'b', name: 'ICICI', type: 'credit', accountNumber: '4000 1111 2222 9876' } as Account;
        expect(otherCard('9876', a, [a, b])?.id).toBe('b');
        expect(otherCard('1234', a, [a, b])).toBeUndefined();
        expect(otherCard('5555', a, [a, b])).toBeUndefined();
    });
});

describe('readPdfLines', () => {
    const load = () => import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as Promise<typeof import('pdfjs-dist')>;
    const make = (userPassword?: string) => {
        const doc = new jsPDF(userPassword ? { encryption: { userPassword, ownerPassword: 'owner', userPermissions: [] } } : {});
        doc.setFontSize(9);
        [['18/11/2026', 'SWIGGY BANGALORE', '450.50'], ['20/11/2026', 'AMAZON', '1,299.00']].forEach(([d, n, a], i) => {
            doc.text(a, 170, 40 + i * 6); doc.text(d, 15, 40 + i * 6); doc.text(n, 45, 40 + i * 6);
        });
        return doc.output('arraybuffer');
    };
    it('reads a PDF into lines that parse', async () => {
        const r = await readPdfLines(make(), undefined, load);
        expect(r).toEqual({ ok: true, lines: ['18/11/2026   SWIGGY BANGALORE   450.50', '20/11/2026   AMAZON   1,299.00'] });
    });
    it('asks for the password, refuses a wrong one, opens with the right one', async () => {
        const locked = make('demo');
        expect(await readPdfLines(locked, undefined, load)).toEqual({ ok: false, reason: 'password' });
        expect(await readPdfLines(locked, 'nope', load)).toEqual({ ok: false, reason: 'wrong-password' });
        expect(await readPdfLines(locked, 'demo', load)).toMatchObject({ ok: true });
    });
    it('says so when a file has no text or is not a PDF', async () => {
        expect(await readPdfLines(new jsPDF().output('arraybuffer'), undefined, load)).toEqual({ ok: false, reason: 'no-text' });
        expect(await readPdfLines(new TextEncoder().encode('hello').buffer as ArrayBuffer, undefined, load)).toEqual({ ok: false, reason: 'unreadable' });
    });
    it('joins letters drawn separately into one word', () => {
        const p = (text: string, x: number) => ({ text, x, y: 10, width: 5, size: 8 });
        expect(joinPieces([p('B', 5), p('A', 0), p('C', 12), p('D', 60)])).toEqual(['AB C   D']);
    });
});
