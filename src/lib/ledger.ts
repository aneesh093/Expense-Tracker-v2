import type { Account, Transaction } from '../types';

/**
 * Ledger: the single place that decides how a transaction changes account balances,
 * and whether a transaction is allowed. Pure functions only (no store / DB access),
 * so the rules can be unit-tested and every add / edit / delete / mandate uses the same logic.
 */

export type TxResult = { ok: true } | { ok: false; error: string };

export const ok = (): TxResult => ({ ok: true });
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Round to paise to stop floating-point drift (e.g. 0.1 + 0.2) from accumulating in balances. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const formatINR = (n: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n);

/** Accounts whose balance must not go below zero (cards and loans are allowed to grow). */
export const isBalanceRestricted = (account: Account) => account.type !== 'credit' && account.type !== 'loan';

/** Change to the SOURCE account's balance when the transaction is applied. */
const sourceDelta = (account: Account, t: Transaction) => {
    if (t.type === 'income') return t.amount;
    // Expense / transfer out: a loan's outstanding grows, everything else shrinks
    return account.type === 'loan' ? t.amount : -t.amount;
};

/** Change to the DESTINATION account's balance for a transfer. */
const destinationDelta = (account: Account, t: Transaction) =>
    // Transfer in: a loan's outstanding shrinks (repayment), everything else grows
    account.type === 'loan' ? -t.amount : t.amount;

const adjustSection = (account: Account, sectionId: string | undefined, delta: number): Account['sections'] => {
    if (!sectionId || !account.sections) return account.sections;
    return account.sections.map((s) => (s.id === sectionId ? { ...s, amount: round2(s.amount + delta) } : s));
};

/**
 * Apply (sign = 1) or revert (sign = -1) a transaction's effect on account balances.
 * Untouched accounts keep their object identity, so callers can detect what changed.
 * Accounts that no longer exist (deleted) are simply skipped.
 */
export function applyTransaction(accounts: Account[], t: Transaction, sign: 1 | -1): Account[] {
    if (t.excludeFromBalance) return accounts;
    return accounts.map((acc) => {
        let next = acc;
        if (acc.id === t.accountId && !t.paidOutsideApp) {
            const delta = sign * sourceDelta(acc, t);
            next = { ...next, balance: round2(next.balance + delta), sections: adjustSection(next, t.sectionId, delta) };
        }
        if (t.type === 'transfer' && acc.id === t.toAccountId) {
            const delta = sign * destinationDelta(acc, t);
            next = { ...next, balance: round2(next.balance + delta), sections: adjustSection(next, t.toSectionId, delta) };
        }
        return next;
    });
}

/**
 * Check a transaction against the given balances. For an edit, pass the balances AFTER the
 * previous version has been reverted, plus that previous version.
 */
export function validateTransaction(accounts: Account[], t: Transaction, previous?: Transaction): TxResult {
    if (!Number.isFinite(t.amount) || t.amount <= 0) return fail('Enter an amount greater than zero.');

    const source = accounts.find((a) => a.id === t.accountId);
    // An edit of a transaction whose account was deleted is allowed to keep that reference
    const keepsDeletedSource = !!previous && previous.accountId === t.accountId;
    if (!source && !keepsDeletedSource) return fail('Choose an account.');

    if (t.type === 'transfer') {
        if (!t.toAccountId) return fail('Choose the account to transfer to.');
        if (t.toAccountId === t.accountId) {
            // Within one account only between two of its sections (moving money from one envelope to another)
            if (!t.sectionId || !t.toSectionId) return fail('Source and destination accounts must be different. To move money inside one account, choose a section on both sides.');
            if (t.sectionId === t.toSectionId) return fail('Choose two different sections.');
            if (source && !isBalanceRestricted(source)) return fail('Money can be moved between sections of bank, cash and wallet accounts only.');
        }
        const keepsDeletedDest = !!previous && previous.toAccountId === t.toAccountId;
        if (!accounts.some((a) => a.id === t.toAccountId) && !keepsDeletedDest) {
            return fail('Choose the account to transfer to.');
        }
    }

    if (source && t.type === 'income' && source.type === 'loan') {
        const isLegacy = previous?.type === 'income' && previous.accountId === t.accountId;
        if (!isLegacy) {
            return fail(`Income can't be added to a loan account. To repay "${source.name}", record a transfer into it instead.`);
        }
    }

    if (source && !t.excludeFromBalance && !t.paidOutsideApp && (t.type === 'expense' || t.type === 'transfer') && isBalanceRestricted(source)) {
        let available = source.balance;
        let where = `"${source.name}"`;
        if (t.sectionId && source.sections) {
            const section = source.sections.find((s) => s.id === t.sectionId);
            if (section && section.amount < available) {
                available = section.amount;
                where = `the "${section.name}" section of "${source.name}"`;
            }
        }
        if (round2(t.amount) > round2(available)) {
            return fail(`Not enough balance in ${where}. Available: ${formatINR(Math.max(0, available))}.`);
        }
    }

    return ok();
}

/** IDs of accounts whose object changed between two account lists (for persisting only what changed). */
export const changedAccounts = (before: Account[], after: Account[]): Account[] =>
    after.filter((acc, i) => acc !== before[i]);

// ---------------------------------------------------------------------------
// Balances are CALCULATED: opening balance + every transaction's effect.
// Nothing has to overwrite a shared balance, so two devices adding, editing, deleting or
// running the same mandate always end up with the same, correct figure.
// ---------------------------------------------------------------------------

type Effect = { balance: number; sections: Record<string, number> };

function ledgerEffects(accounts: Account[], transactions: Transaction[]): Map<string, Effect> {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const effects = new Map<string, Effect>(accounts.map((a) => [a.id, { balance: 0, sections: {} }]));
    const apply = (id: string | undefined, sectionId: string | undefined, delta: (a: Account) => number) => {
        const account = id ? byId.get(id) : undefined;
        if (!account) return;
        const effect = effects.get(account.id)!;
        const d = delta(account);
        effect.balance += d;
        if (sectionId) effect.sections[sectionId] = (effect.sections[sectionId] ?? 0) + d;
    };
    for (const t of transactions) {
        if (t.excludeFromBalance) continue;
        if (!t.paidOutsideApp) apply(t.accountId, t.sectionId, (a) => sourceDelta(a, t));
        if (t.type === 'transfer') apply(t.toAccountId, t.toSectionId, (a) => destinationDelta(a, t));
    }
    return effects;
}

/** Fill in each account's balance and section amounts. Accounts not converted yet keep their stored balance. */
export function deriveAccounts(accounts: Account[], transactions: Transaction[]): Account[] {
    const effects = ledgerEffects(accounts, transactions);
    return accounts.map((a) => {
        if (a.openingBalance === undefined) return a;
        const effect = effects.get(a.id)!;
        return {
            ...a,
            balance: round2(a.openingBalance + effect.balance),
            sections: a.sections?.map((s) => ({
                ...s,
                amount: round2((a.openingSections?.[s.id] ?? 0) + (effect.sections[s.id] ?? 0)),
            })),
        };
    });
}

/** Work out the opening figures that make the account's CURRENT balance and sections come out right. */
export function withOpening(account: Account, transactions: Transaction[]): Account {
    const effect = ledgerEffects([account], transactions).get(account.id)!;
    return {
        ...account,
        openingBalance: round2((Number(account.balance) || 0) - effect.balance),
        openingSections: Object.fromEntries(
            (account.sections ?? []).map((s) => [s.id, round2((Number(s.amount) || 0) - (effect.sections[s.id] ?? 0))])
        ),
    };
}
