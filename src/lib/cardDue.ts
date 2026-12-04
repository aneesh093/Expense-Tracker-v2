import { differenceInCalendarDays } from 'date-fns';
import type { Account } from '../types';
import { clampDayToMonth } from './mandateDates';

export interface CardDue { account: Account; amount: number; dueDate: Date; daysLeft: number }

/**
 * The due date of the bill from the most recent statement: the first `dueDate` day after the
 * last statement date (e.g. statement 20 Nov, due day 5 -> 5 Dec; statement 1 Dec, due 20 -> 20 Dec).
 */
export function currentDueDate(statementDay: number, dueDay: number, today: Date): Date {
    const y = today.getFullYear();
    const m = today.getMonth();
    const statementThisMonth = new Date(y, m, clampDayToMonth(y, m, statementDay));
    const lastStatement = today.getDate() > statementThisMonth.getDate()
        ? statementThisMonth
        : new Date(y, m - 1, clampDayToMonth(y, m - 1, statementDay));
    const sy = lastStatement.getFullYear();
    const sm = lastStatement.getMonth();
    const sameMonth = new Date(sy, sm, clampDayToMonth(sy, sm, dueDay));
    return sameMonth > lastStatement ? sameMonth : new Date(sy, sm + 1, clampDayToMonth(sy, sm + 1, dueDay));
}

/** Cards with an unpaid billed amount whose due date is within `withinDays` (or already passed), soonest first. */
export function cardsDueSoon(
    accounts: Account[],
    billedOf: (accountId: string) => number,
    today = new Date(),
    withinDays = 10
): CardDue[] {
    return accounts
        .filter((a) => a.type === 'credit' && a.creditCardDetails && a.includeInNetWorth !== false)
        .map((account) => {
            const { statementDate, dueDate } = account.creditCardDetails!;
            const due = currentDueDate(statementDate, dueDate, today);
            return { account, amount: billedOf(account.id), dueDate: due, daysLeft: differenceInCalendarDays(due, today) };
        })
        .filter((c) => c.amount > 0.005 && c.daysLeft <= withinDays)
        .sort((a, b) => a.daysLeft - b.daysLeft);
}
