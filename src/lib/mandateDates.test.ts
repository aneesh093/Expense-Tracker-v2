import { describe, it, expect, vi, afterEach } from 'vitest';
import { isMandateDue, mandatePaymentId, mandateTransaction, clampDayToMonth, getNextMandateExecutionDateStr, getLocalYYYYMMDD } from './mandateDates';
import type { Mandate } from '../types';

const mandate = (dayOfMonth: number, extra: Partial<Mandate> = {}): Mandate => ({
    id: 'm', sourceAccountId: 'a', destinationAccountId: 'b', amount: 100, dayOfMonth, description: 'x', isEnabled: true, ...extra,
});

afterEach(() => vi.useRealTimers());

describe('clampDayToMonth', () => {
    it('clamps day 31 to the last day of shorter months', () => {
        expect(clampDayToMonth(2026, 3, 31)).toBe(30); // April
        expect(clampDayToMonth(2026, 1, 31)).toBe(28); // Feb 2026
        expect(clampDayToMonth(2028, 1, 31)).toBe(29); // Feb 2028 (leap)
        expect(clampDayToMonth(2026, 0, 15)).toBe(15);
    });
});

describe('getNextMandateExecutionDateStr', () => {
    it('is this month when the day has not passed and it has not run', () => {
        vi.useFakeTimers({ now: new Date(2026, 11, 1, 10) });
        expect(getNextMandateExecutionDateStr(mandate(5))).toBe('2026-12-05');
    });

    it('moves to next month once this month has run or the day has passed', () => {
        vi.useFakeTimers({ now: new Date(2026, 11, 10, 10) });
        expect(getNextMandateExecutionDateStr(mandate(5))).toBe('2027-01-05');
        vi.setSystemTime(new Date(2026, 11, 1, 10));
        expect(getNextMandateExecutionDateStr(mandate(5, { lastRunDate: '2026-12-05' }))).toBe('2027-01-05');
    });

    it('never rolls day 31 into the following month', () => {
        vi.useFakeTimers({ now: new Date(2027, 1, 1, 10) }); // 1 Feb 2027
        expect(getNextMandateExecutionDateStr(mandate(31))).toBe('2027-02-28');
    });
});

describe('getLocalYYYYMMDD', () => {
    it('formats in local time', () => {
        expect(getLocalYYYYMMDD(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    });
});

describe('isMandateDue', () => {
    const today = new Date(2026, 11, 10);
    it('runs once the day has arrived, if not run or skipped this month', () => {
        expect(isMandateDue(mandate(5), today)).toBe(true);
        expect(isMandateDue(mandate(15), today)).toBe(false);
        expect(isMandateDue(mandate(5, { isEnabled: false }), today)).toBe(false);
        expect(isMandateDue(mandate(5, { lastRunDate: '2026-11-05' }), today)).toBe(true);
        expect(isMandateDue(mandate(5, { lastRunDate: '2026-12-05' }), today)).toBe(false);
        expect(isMandateDue(mandate(5, { lastSkippedDate: '2026-12-05' }), today)).toBe(false);
    });
    it('does not pay this month again after next month was paid early', () => {
        expect(isMandateDue(mandate(5, { lastRunDate: '2027-01-05' }), today)).toBe(false);
    });
    it('gives one payment ID per mandate per month', () => {
        expect(mandatePaymentId('m', '2026-12-05')).toBe(mandatePaymentId('m', '2026-12-31'));
        expect(mandatePaymentId('m', '2026-12-05')).not.toBe(mandatePaymentId('m', '2027-01-05'));
    });
});

describe('mandateTransaction', () => {
    it('is a transfer for older mandates', () => {
        expect(mandateTransaction(mandate(5), 'p', 'd')).toMatchObject({ type: 'transfer', accountId: 'a', toAccountId: 'b', category: 'Transfer', note: 'Mandate: x' });
    });
    it('records a recurring expense or income in its category, without a destination', () => {
        const rent = mandateTransaction(mandate(1, { kind: 'expense', category: 'Rent', destinationAccountId: '' }), 'p', 'd');
        expect(rent).toMatchObject({ type: 'expense', accountId: 'a', category: 'Rent', amount: 100 });
        expect(rent.toAccountId).toBeUndefined();
        expect(mandateTransaction(mandate(1, { kind: 'income', category: 'Salary' }), 'p', 'd')).toMatchObject({ type: 'income', category: 'Salary' });
    });
});
