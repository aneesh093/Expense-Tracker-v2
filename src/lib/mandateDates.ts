import type { Mandate, Transaction } from '../types';

export const getLocalYYYYMMDD = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

// Clamp a mandate's day to the last day of the given month (e.g. 31 -> 30 in April, 28/29 in Feb)
export const clampDayToMonth = (year: number, month: number, day: number) =>
    Math.min(day, new Date(year, month + 1, 0).getDate());

export const getNextMandateExecutionDateStr = (mandate: Mandate): string => {
    const now = new Date();
    const currentDay = now.getDate();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    let execDate = new Date(currentYear, currentMonth, clampDayToMonth(currentYear, currentMonth, mandate.dayOfMonth));

    const execMonthYear = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    const lastRunMonthYear = mandate.lastRunDate?.substring(0, 7);
    const lastSkippedMonthYear = mandate.lastSkippedDate?.substring(0, 7);

    if (currentDay > execDate.getDate() || lastRunMonthYear === execMonthYear || lastSkippedMonthYear === execMonthYear) {
        const nextMonth = new Date(currentYear, currentMonth + 1, 1);
        execDate = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), clampDayToMonth(nextMonth.getFullYear(), nextMonth.getMonth(), mandate.dayOfMonth));
    }

    return getLocalYYYYMMDD(execDate);
};

/**
 * Should this mandate run automatically today? Compares with >= so a payment already made
 * for a LATER month (paid early) doesn't make this month run again.
 */
export const isMandateDue = (mandate: Mandate, today: Date): boolean => {
    const month = getLocalYYYYMMDD(today).substring(0, 7);
    const done = (date?: string) => !!date && date.substring(0, 7) >= month;
    return mandate.isEnabled &&
        today.getDate() >= clampDayToMonth(today.getFullYear(), today.getMonth(), mandate.dayOfMonth) &&
        !done(mandate.lastRunDate) && !done(mandate.lastSkippedDate);
};

/** One fixed ID per mandate per month, so two devices running it record the SAME payment, not two. */
export const mandatePaymentId = (mandateId: string, runDate: string) => `mandate-${mandateId}-${runDate.substring(0, 7)}`;

/** The transaction a mandate records: a transfer (default), or a recurring expense / income. */
export function mandateTransaction(mandate: Mandate, id: string, date: string): Transaction {
    const kind = mandate.kind ?? 'transfer';
    const base = { id, accountId: mandate.sourceAccountId, amount: mandate.amount, date, note: `Mandate: ${mandate.description}` };
    return kind === 'transfer'
        ? { ...base, type: 'transfer', toAccountId: mandate.destinationAccountId, category: 'Transfer' }
        : { ...base, type: kind, category: mandate.category || (kind === 'income' ? 'Income' : 'Bills') };
}
