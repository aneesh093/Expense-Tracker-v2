import { describe, it, expect } from 'vitest';
import { parseMessage } from './messageParse';

// Made-up messages in the style these banks and apps use (numbers are not real)
const now = new Date(2026, 11, 14, 18, 0);
const at = (y: number, m: number, d: number, h = 12, min = 0, s = 0) => new Date(y, m, d, h, min, s).toISOString();
const read = (text: string) => parseMessage(text, now);

describe('parseMessage: banks', () => {
    it('HDFC UPI payment', () => {
        expect(read('Sent Rs.250.00\nFrom HDFC Bank A/C *1234\nTo SWIGGY\nOn 13/12/26\nRef 434512345678\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808'))
            .toEqual({ amount: 250, kind: 'expense', digits: '1234', via: 'account', party: 'SWIGGY', date: at(2026, 11, 13), ref: '434512345678', bank: 'HDFC' });
    });
    it('HDFC money received', () => {
        expect(read('Update! INR 5,000.00 deposited in HDFC Bank A/c XX1234 on 14-DEC-26 for UPI-434512345678-RAVI KUMAR-ravi@okaxis.Avl bal:INR 45,000.00'))
            .toMatchObject({ amount: 5000, kind: 'income', digits: '1234', party: 'RAVI KUMAR', ref: '434512345678', bank: 'HDFC' });
    });
    it('HDFC card spend, new and old wording', () => {
        expect(read('Spent Rs.1,500.00 On HDFC Bank Card 1234 At AMAZON PAY INDIA On 2026-12-14:10:22:33 Bal Rs.98,500.00 Not You? Call 18002586161'))
            .toEqual({ amount: 1500, kind: 'expense', digits: '1234', via: 'card', party: 'AMAZON PAY INDIA', date: at(2026, 11, 14, 10, 22, 33), bank: 'HDFC' });
        expect(read('Thank you for using your HDFC Bank Credit Card ending 5678 for Rs 899.00 at ZOMATO on 12-12-2026 21:05:10. Authorization code:- 123456'))
            .toMatchObject({ amount: 899, kind: 'expense', digits: '5678', via: 'card', party: 'ZOMATO', date: at(2026, 11, 12, 21, 5, 10) });
    });
    it('ICICI UPI payment and money received', () => {
        expect(read('ICICI Bank Acct XX123 debited for Rs 250.00 on 14-Dec-26; SWIGGY credited. UPI:434512345678. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766'))
            .toMatchObject({ amount: 250, kind: 'expense', digits: '123', via: 'account', party: 'SWIGGY', ref: '434512345678', bank: 'ICICI' });
        expect(read('Dear Customer, Acct XX123 is credited with Rs 5,000.00 on 14-Dec-26 from RAVI KUMAR. UPI:434512345678-ICICI Bank.'))
            .toMatchObject({ amount: 5000, kind: 'income', digits: '123', party: 'RAVI KUMAR', bank: 'ICICI' });
    });
    it('ICICI card spend', () => {
        expect(read('INR 1,500.00 spent using ICICI Bank Card XX9876 on 14-Dec-26 on AMAZON. Avl Limit: INR 98,500.00. If not you, call 1800 2662/SMS BLOCK 9876 to 9215676766'))
            .toMatchObject({ amount: 1500, kind: 'expense', digits: '9876', via: 'card', party: 'AMAZON', bank: 'ICICI' });
    });
    it('Bank of Baroda payment and money received', () => {
        expect(read('Rs.250.00 transferred from A/c ...1234 to:UPI/434512345678. Total Bal:Rs.10,000.00CR. Avlbl Amt:Rs.10,000.00(14-12-2026 10:22:33) - Bank of Baroda'))
            .toMatchObject({ amount: 250, kind: 'expense', digits: '1234', ref: '434512345678', bank: 'BOB', date: at(2026, 11, 14, 10, 22, 33) });
        expect(read('Rs.5000.00 Credited to A/c ...1234 thru UPI/434512345678 by ravi@okaxis. Total Bal:Rs.15000.00CR. Avlbl Amt:Rs.15000.00(14-12-2026 10:22:33) - Bank of Baroda'))
            .toMatchObject({ amount: 5000, kind: 'income', digits: '1234', party: 'ravi@okaxis', bank: 'BOB' });
    });
    it('a payment received on a credit card is marked as a bill payment', () => {
        expect(read('Payment of Rs 10,000.00 has been received on your HDFC Bank Credit Card XX1234 on 14-12-2026.'))
            .toMatchObject({ amount: 10000, kind: 'income', via: 'card', digits: '1234', cardBillPayment: true });
    });
});

describe('parseMessage: UPI app notifications', () => {
    it('reads paid and received, with no account digits', () => {
        expect(read('₹250 paid to Swiggy')).toEqual({ amount: 250, kind: 'expense', via: 'app', party: 'Swiggy' });
        expect(read('Paid ₹40 to Ramesh Tea Stall')).toMatchObject({ amount: 40, kind: 'expense', party: 'Ramesh Tea Stall' });
        expect(read('Received ₹500 from Ravi Kumar')).toMatchObject({ amount: 500, kind: 'income', party: 'Ravi Kumar' });
        expect(read('Ravi Kumar paid you ₹500')).toMatchObject({ amount: 500, kind: 'income', party: 'Ravi Kumar' });
    });
});

describe('parseMessage: not payments', () => {
    it.each([
        '123456 is the OTP for txn of Rs 500 at AMAZON on HDFC Bank card 1234',
        'HDFC Bank Credit Card XX1234 statement: Total due Rs 15,000, Min due Rs 750, due on 22-12-26',
        'RAVI has requested Rs 500 from you on Google Pay',
        'Rs 250 payment to SWIGGY failed. Amount debited will be reversed',
        'Avl bal in A/c XX1234 is Rs 45,000.00 on 14-Dec-26',
        'Congratulations! You are pre-approved for a loan of Rs 5,00,000',
        'Your SIP of Rs 5000 will be debited on 15-12-2026',
    ])('%s', (text) => expect(read(text)).toBeNull());
});

describe('parseMessage: dates', () => {
    it('ignores a date of today with no time, and dates far away', () => {
        expect(read('Sent Rs.10 From HDFC Bank A/C *1234 To X On 14/12/26')?.date).toBeUndefined();
        expect(read('Sent Rs.10 From HDFC Bank A/C *1234 To X On 14/12/25')?.date).toBeUndefined();
    });
});
