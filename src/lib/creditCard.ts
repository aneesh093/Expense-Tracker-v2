import type { Account, Transaction } from '../types';

export type CreditCardStats = { unbilled: number; billed: number; totalDue: number };
export const computeCreditCardStats = (accounts: Account[], transactions: Transaction[], accountId: string, asOfDate?: Date): CreditCardStats => {
    const account = accounts.find(a => a.id === accountId);
    if (!account || account.type !== 'credit' || !account.creditCardDetails) {
        return { unbilled: 0, billed: 0, totalDue: account?.balance || 0 };
    }

    const effectiveDate = asOfDate || new Date();
    const { statementDate } = account.creditCardDetails;
    const year = effectiveDate.getFullYear();
    const month = effectiveDate.getMonth();

    // 1. Cycle boundaries
    let previousBillingDate: Date;
    let nextBillingDate: Date;
    if (effectiveDate.getDate() <= statementDate) {
        // Before or on this month's statement date
        previousBillingDate = new Date(year, month - 1, statementDate, 23, 59, 59);
        nextBillingDate = new Date(year, month, statementDate, 23, 59, 59);
    } else {
        // After this month's statement date
        previousBillingDate = new Date(year, month, statementDate, 23, 59, 59);
        nextBillingDate = new Date(year, month + 1, statementDate, 23, 59, 59);
    }

    // Net impact on this card (positive = increases debt, negative = reduces debt)
    const getImpact = (t: Transaction) => {
        if (t.excludeFromBalance) return 0;
        if (t.accountId === accountId) {
            // Outgoing: Expense/Transfer increases debt, Income (Refund) reduces it
            return (t.type === 'expense' || t.type === 'transfer') ? t.amount : (t.type === 'income' ? -t.amount : 0);
        }
        if (t.toAccountId === accountId) {
            // Incoming transfer reduces debt unless explicitly flagged as not a bill payment
            if (t.type === 'transfer') return t.isBillPayment === false ? 0 : -t.amount;
            return -t.amount;
        }
        return 0;
    };

    const prevTime = previousBillingDate.getTime();
    const nextTime = nextBillingDate.getTime();
    const effTime = effectiveDate.getTime();

    let totalBillPayments = 0;
    let unbilledAmount = 0;
    let historicalBilledSpent = 0;
    let futureImpact = 0;

    // One pass over this card's transactions only (all others have zero impact),
    // parsing each date once instead of once per filter.
    for (const t of transactions) {
        if (t.accountId !== accountId && t.toAccountId !== accountId) continue;
        const time = new Date(t.date).getTime();
        const impact = getImpact(t);
        const isBillPayment = t.toAccountId === accountId && t.type === 'transfer' && t.isBillPayment !== false;
        const isAdjustment = t.accountId === accountId && !!t.isAdjustment;

        // 2. Bill payments on or before the effective date
        if (isBillPayment && time <= effTime) totalBillPayments += t.amount;

        // 3. Unbilled: current cycle, capped at effective date; bill payments and adjustments excluded
        if (!isAdjustment && !isBillPayment && time > prevTime && time <= nextTime && time <= effTime) {
            unbilledAmount += impact;
        }

        // 4. Historical billed spend (no bill payments); adjustments always count as billed
        if (!isBillPayment && (isAdjustment || time <= prevTime)) historicalBilledSpent += impact;

        // Transactions after the effective date, to derive total due at that date
        if (time > effTime) futureImpact += impact;
    }

    return {
        unbilled: unbilledAmount,
        billed: Math.max(0, historicalBilledSpent - totalBillPayments),
        totalDue: account.balance - futureImpact
    };
};
