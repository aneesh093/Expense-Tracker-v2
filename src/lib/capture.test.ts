import { describe, it, expect } from 'vitest';
import { readCaptureLink, decideCapture, mergeParsed, suggestAccount, suggestCategory, findRecorded, type CapturedMessage, type CaptureRules } from './capture';
import { parseMessage, type ParsedMessage } from './messageParse';
import type { Account, Category, Transaction } from '../types';

const noRules: CaptureRules = { accounts: {}, categories: {} };
const acc = (id: string, name: string, type: Account['type'], extra: Partial<Account> = {}) => ({ id, name, type, balance: 0, color: '#000', ...extra }) as Account;
const accounts = [acc('hdfc', 'HDFC Savings', 'savings', { isPrimary: true }), acc('icici', 'ICICI 0123', 'savings'),
    acc('bob', 'Bank of Baroda', 'savings'), acc('regalia', 'C - Regalia', 'credit'), acc('rupay', 'HDFC Rupay 4321', 'credit')];

describe('readCaptureLink', () => {
    it('reads an automation link, keeping & and # inside the message', () => {
        expect(readCaptureLink('', '#src=notification&text=Paid%20%E2%82%B940%20to%20A%26B%20%23tea'))
            .toEqual({ text: 'Paid ₹40 to A&B #tea', source: 'notification' });
        expect(readCaptureLink('', '#text=Sent Rs.10')).toEqual({ text: 'Sent Rs.10', source: 'sms' });
    });
    it('reads the share sheet, and nothing from an empty link', () => {
        expect(readCaptureLink('?title=HDFC&text=Sent+Rs.10', '')).toEqual({ text: 'HDFC Sent Rs.10', source: 'share' });
        expect(readCaptureLink('', '')).toBeNull();
    });
});

describe('decideCapture', () => {
    const at = '2026-12-14T10:00:00.000Z';
    const sms = parseMessage('Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY Ref 434512345678')!;
    const app = parseMessage('₹250 paid to Swiggy Instamart')!;
    const item = (parsed: ParsedMessage, status: CapturedMessage['status'] = 'new', text = 'x'): CapturedMessage =>
        ({ id: 'c1', text, source: 'sms', receivedAt: at, parsed, status });

    it('joins the GPay notification and the bank SMS for one payment', () => {
        const d = decideCapture([item(sms)], 'y', app, '2026-12-14T10:01:00.000Z');
        expect(d.action).toBe('merge');
        expect(mergeParsed(sms, app)).toMatchObject({ amount: 250, digits: '1234', via: 'account', ref: '434512345678', party: 'Swiggy Instamart', bank: 'HDFC' });
    });
    it('a different time or amount is a new payment; the same message again is a duplicate', () => {
        expect(decideCapture([item(sms)], 'y', app, '2026-12-14T11:00:00.000Z').action).toBe('add');
        expect(decideCapture([item(sms)], 'y', { ...app, amount: 251 }, at).action).toBe('add');
        expect(decideCapture([item(sms, 'added', 'same')], 'same', sms, at).action).toBe('duplicate');
        expect(decideCapture([item(sms, 'dismissed')], 'z', app, at).action).toBe('duplicate');
    });
});

describe('suggestAccount', () => {
    const p = (text: string) => parseMessage(text)!;
    it('matches by digits in the name, then by bank name', () => {
        expect(suggestAccount(p('Acct XX123 debited for Rs 5 on 14-Dec-26; A credited'), accounts, noRules)).toBe('icici');
        expect(suggestAccount(p('Spent Rs.5 On HDFC Bank Card 4321 At X'), accounts, noRules)).toBe('rupay');
        expect(suggestAccount(p('Rs.5 transferred from A/c ...9999 to:UPI/1 - Bank of Baroda'), accounts, noRules)).toBe('bob');
        expect(suggestAccount(p('Sent Rs.5 From HDFC Bank A/C *9999 To X'), accounts, noRules)).toBe('hdfc');
    });
    it('asks when unsure, and uses what was chosen before', () => {
        const card = p('Spent Rs.5 On HDFC Bank Card 1111 At X'); // two HDFC cards? only one fits by name -> ask
        expect(suggestAccount(card, [...accounts, acc('millennia', 'HDFC Millennia', 'credit')], noRules)).toBeUndefined();
        expect(suggestAccount(card, accounts, { accounts: { 'HDFC:1111': 'regalia' }, categories: {} })).toBe('regalia');
    });
    it('UPI app notifications go to the primary account unless taught otherwise', () => {
        expect(suggestAccount(p('Paid ₹40 to Tea'), accounts, noRules)).toBe('hdfc');
        expect(suggestAccount(p('Paid ₹40 to Tea'), accounts, { accounts: { app: 'icici' }, categories: {} })).toBe('icici');
    });
});

describe('suggestCategory', () => {
    const cats = [{ id: '1', name: 'Food', type: 'expense' }, { id: '2', name: 'Others', type: 'expense' }, { id: '3', name: 'Salary', type: 'income' }] as Category[];
    it('uses the category chosen before for this payee, else Others', () => {
        const p = parseMessage('Paid ₹40 to Swiggy')!;
        expect(suggestCategory(p, cats, noRules)).toBe('Others');
        expect(suggestCategory(p, cats, { accounts: {}, categories: { 'expense:swiggy': 'Food' } })).toBe('Food');
        expect(suggestCategory(parseMessage('Received ₹5 from A')!, cats, noRules)).toBe('Salary');
    });
});

describe('findRecorded', () => {
    const p = parseMessage('Paid ₹40 to Tea')!;
    const t = { id: 't', type: 'expense', accountId: 'hdfc', amount: 40, category: 'Food', date: '2026-12-14T09:00:00.000Z' } as Transaction;
    it('finds an entry already made by hand', () => {
        expect(findRecorded(p, '2026-12-14T10:00:00.000Z', [t], 'hdfc')).toBe(t);
        expect(findRecorded(p, '2026-12-14T10:00:00.000Z', [t], 'icici')).toBeUndefined();
        expect(findRecorded(p, '2026-12-16T10:00:00.000Z', [t], 'hdfc')).toBeUndefined();
    });
});
