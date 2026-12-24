import { create } from 'zustand';
import { liveQuery } from 'dexie';
import * as security from '../lib/security';
import { type Account, type AccountType, type AccountOrderMode, type Transaction, type Category, type Event, type Mandate, type AuditTrail, type InvestmentLog, type EventLog, type EventPlan, type FinanceSettings, type Bill } from '../types';
import { db, dbHelpers, migrateFromLocalStorage, convertLegacyAccounts, moveBillImagesOut } from '../lib/db';
import { splitBill } from '../lib/bills';
import { readSharedSettings, saveSetting, adoptSharedSettings, restoreSettings, DEFAULT_TYPE_ORDER } from '../lib/settings';
import { computeCreditCardStats, type CreditCardStats } from '../lib/creditCard';
import { getLocalYYYYMMDD, clampDayToMonth, getNextMandateExecutionDateStr, isMandateDue, mandatePaymentId, mandateTransaction } from '../lib/mandateDates';
import { parseMessage } from '../lib/messageParse';
import type { StatementChoice } from '../lib/statement';
import { decideCapture, mergeParsed, readRules, accountKey, partyKey, capturedDate, CAPTURE_ACCOUNTS_KEY, CAPTURE_CATEGORIES_KEY, type CapturedMessage, type CaptureRules, type CaptureSource } from '../lib/capture';
import { isBalanceRestricted, applyTransaction, validateTransaction, changedAccounts, deriveAccounts, withOpening, ok, fail, type TxResult } from '../lib/ledger';

// Credit card stats cache, keyed by the transactions array (a new array on every change)
const ccStatsCache = new WeakMap<Transaction[], { accounts: Account[]; results: Map<string, CreditCardStats> }>();

export const DEFAULT_ACCOUNT_TYPE_ORDER = DEFAULT_TYPE_ORDER as AccountType[];


// Audit entries copy whole transactions; drop the (potentially large) base64 bill image
// so every edit doesn't duplicate megabytes of image data into the audit table.
const stripBillImage = (t: Transaction): Transaction => {
    if (!t.billImage) return t;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { billImage, ...rest } = t;
    return rest;
};

/** A button on a notice, e.g. Undo. Notices with one hide themselves after a few seconds. */
export type NoticeAction = { label: string; run: () => void };

export type CaptureOutcome = { result: 'added' | 'merged' | 'duplicate' | 'unreadable'; item?: CapturedMessage };
export type CaptureChoice = { accountId: string; category: string; note: string; date: string };

interface FinanceState {
    accounts: Account[];
    transactions: Transaction[];
    categories: Category[];
    events: Event[];
    isInitialized: boolean;
    isBalanceHidden: boolean;
    isAccountsBalanceHidden: boolean;
    auditTrails: AuditTrail[];
    investmentLogs: InvestmentLog[];
    eventLogs: EventLog[];
    eventPlans: EventPlan[];
    showEventsInReport: boolean;
    showLogsInReport: boolean;
    showManualInReport: boolean;
    showCategorySummaryInReport: boolean;
    showBudgetAndLimitsInReport: boolean;
    pdfIncludeCharts: boolean;
    pdfIncludeAccountSummary: boolean;
    pdfIncludeTransactions: boolean;
    pdfIncludeEventSummary: boolean;
    autoMonthlyReport: boolean;
    showInvestmentAccounts: boolean;
    showAuditTrail: boolean;
    isLocked: boolean;
    // A message for the user (e.g. a save that failed, a mandate that couldn't run)
    notice: { kind: 'error' | 'info'; message: string; action?: NoticeAction } | null;
    // The event new transactions are added to automatically ("I'm in Bangalore now")
    activeEventId: string | null;
    setActiveEventId: (id: string | null) => void;
    showNotice: (kind: 'error' | 'info', message: string, action?: NoticeAction) => void;
    // Put back a transaction that was just deleted (Undo)
    restoreTransaction: (transaction: Transaction, billImage?: string) => TxResult;
    dismissNotice: () => void;
    hasPasscode: boolean;
    useBiometrics: boolean; // a fingerprint/face passkey exists on this device

    // Initialize store from IndexedDB
    initialize: () => Promise<void>;

    setShowInvestmentAccounts: (show: boolean) => void;
    setShowAuditTrail: (show: boolean) => void;
    setPasscode: (passcode: string | null) => Promise<void>;
    setUseBiometrics: (use: boolean) => Promise<void>;
    unlockApp: (passcode: string) => Promise<boolean>;
    unlockWithBiometrics: () => Promise<boolean>;
    lockApp: () => void;

    addInvestmentLog: (log: InvestmentLog) => void;
    /** Record what investment accounts are worth on `date` (yyyy-MM-dd), all saved together. */
    recordInvestmentValues: (values: { accountId: string; value: number }[], date: string) => Promise<TxResult>;

    // Payments read from messages, waiting in "To review"
    captured: CapturedMessage[];
    captureRules: CaptureRules;
    captureMessage: (text: string, source: CaptureSource) => Promise<CaptureOutcome>;
    addCaptured: (id: string, choice: CaptureChoice) => Promise<TxResult>;
    dismissCaptured: (id: string) => Promise<void>;
    /** Record lines chosen from a card's statement. All or nothing; returns the new entries' ids. */
    addStatementLines: (cardId: string, lines: StatementChoice[]) => { ok: true; ids: string[] } | { ok: false; error: string };
    deleteInvestmentLog: (id: string, reason?: string) => void;

    addEventLog: (log: EventLog) => void;
    updateEventLog: (id: string, updates: Partial<EventLog>) => void;
    deleteEventLog: (id: string) => void;

    addEventPlan: (plan: EventPlan) => void;
    updateEventPlan: (id: string, updates: Partial<EventPlan>) => void;
    deleteEventPlan: (id: string) => void;

    toggleBalanceHidden: () => void;
    setBalanceHidden: (hidden: boolean) => void;
    toggleAccountsBalanceHidden: () => void;
    toggleAccountReportInclusion: (id: string) => void;
    toggleEventReportInclusion: (id: string) => void;

    addAccount: (account: Account) => void;
    updateAccount: (id: string, updates: Partial<Account>) => void;
    deleteAccount: (id: string) => void;

    // Return { ok: false, error } when the change isn't allowed (e.g. not enough balance)
    addTransaction: (transaction: Transaction) => TxResult;
    editTransaction: (id: string, updatedTransaction: Transaction) => TxResult;
    deleteTransaction: (id: string) => TxResult;

    getAccountBalance: (accountId: string) => number;

    addCategory: (category: Category) => void;
    updateCategory: (id: string, updates: Partial<Category>) => void;
    deleteCategory: (id: string) => void;

    addEvent: (event: Event) => void;
    updateEvent: (id: string, updates: Partial<Event>) => void;
    deleteEvent: (id: string) => void;

    getCreditCardStats: (accountId: string, asOfDate?: Date) => { unbilled: number; billed: number; totalDue: number };

    importData: (data: { accounts: Account[], transactions: Transaction[], categories: Category[], events?: Event[], mandates?: Mandate[], auditTrails?: AuditTrail[], investmentLogs?: InvestmentLog[], eventLogs?: EventLog[], eventPlans?: EventPlan[], bills?: Bill[], settings?: FinanceSettings }) => Promise<void>;

    // Mandates
    mandates: Mandate[];
    addMandate: (mandate: Mandate) => void;
    updateMandate: (id: string, updates: Partial<Mandate>) => void;
    deleteMandate: (id: string) => void;
    runMandate: (id: string, runDate?: string, transactionDate?: string) => Promise<TxResult>;
    skipMandate: (id: string) => Promise<void>;
    checkAndRunMandates: () => Promise<void>;
    reorderList: (type: 'accounts' | 'categories' | 'events' | 'mandates', newOrderIds: string[]) => void;

    // Account Type Visibility for Net Worth
    // Stores type keys like "credit", "land", "banking-other", "investment-other"
    hiddenAccountTypes: string[];
    toggleAccountTypeVisibility: (type: AccountType, group?: 'banking' | 'investment') => void;

    reportSortBy: 'date' | 'amount';
    setReportSortBy: (sortBy: 'date' | 'amount') => void;
    accountOrderMode: AccountOrderMode;
    setAccountOrderMode: (mode: AccountOrderMode) => void;
    accountTypeOrder: string[];
    setAccountTypeOrder: (order: string[]) => void;
    reorderAccountTypes: (newOrder: string[]) => void;
    setShowManualInReport: (show: boolean) => void;
    setShowCategorySummaryInReport: (show: boolean) => void;
    setShowBudgetAndLimitsInReport: (show: boolean) => void;
    setPdfIncludeCharts: (show: boolean) => void;
    setPdfIncludeAccountSummary: (show: boolean) => void;
    setPdfIncludeTransactions: (show: boolean) => void;
    setPdfIncludeEventSummary: (show: boolean) => void;
    setAutoMonthlyReport: (on: boolean) => void;
    /** Events and trip logs are one section of the report: sets both stored flags together. */
    setShowEventsAndLogsInReport: (show: boolean) => void;

    // Account Inclusion Settings
    incomeIncludedAccountTypes: string[];
    expenseIncludedAccountTypes: string[];
    setIncomeIncludedAccountTypes: (types: string[]) => void;
    setExpenseIncludedAccountTypes: (types: string[]) => void;
}

const makeAudit = (
    action: AuditTrail['action'],
    entityId: string,
    previous?: Transaction,
    current?: Transaction
): AuditTrail => ({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    action,
    entityType: 'transaction',
    entityId,
    details: {
        ...(previous ? { previous: stripBillImage(previous) } : {}),
        ...(current ? { current: stripBillImage(current) } : {}),
    },
});

type StoreSet = (partial: Partial<FinanceState>) => void;
type StoreGet = () => FinanceState;

/**
 * Apply a ledger change to the store immediately, then save every part of it (transactions,
 * account balances, audit entry) in ONE IndexedDB transaction. If saving fails, the store is
 * rolled back and the user is told, instead of the screen and the saved data silently diverging.
 */
function commitLedgerChange(
    set: StoreSet,
    get: StoreGet,
    change: {
        accounts: Account[];
        transactions: Transaction[];
        audit: AuditTrail;
        changedAccounts: Account[];
        putTransactions?: Transaction[];
        deleteTransactionIds?: string[];
        putBills?: Bill[];
        deleteBillIds?: string[];
    }
) {
    const before = get();
    const snapshot = { accounts: before.accounts, transactions: before.transactions, auditTrails: before.auditTrails };

    set({
        accounts: change.accounts,
        transactions: change.transactions,
        auditTrails: [change.audit, ...before.auditTrails],
    });

    db.transaction('rw', [db.transactions, db.accounts, db.auditTrails, db.bills], async () => {
        if (change.putTransactions?.length) await db.transactions.bulkPut(change.putTransactions);
        if (change.putBills?.length) await db.bills.bulkPut(change.putBills);
        if (change.deleteBillIds?.length) await db.bills.bulkDelete(change.deleteBillIds);
        if (change.deleteTransactionIds?.length) await db.transactions.bulkDelete(change.deleteTransactionIds);
        // Balances are calculated from the transactions; this stored copy is only for older versions and
        // backups. Writing just this field can't undo a rename or section made on another device.
        for (const a of change.changedAccounts) await db.accounts.update(a.id, { balance: a.balance });
        await db.auditTrails.add(change.audit);
    }).catch((error) => {
        console.error('Saving failed, changes rolled back:', error);
        // Only roll back if nothing else changed the ledger in the meantime
        const now = get();
        if (now.transactions === change.transactions && now.accounts === change.accounts) {
            set(snapshot);
        }
        get().showNotice('error', "Couldn't save your last change, so it was undone. Please try again.");
    });
}

/**
 * Keep the store following the database: any change (this tab, another tab, later another device or a
 * restore) shows up by itself. Resolves once everything has loaded the first time.
 */
function followDatabase(set: StoreSet, get: StoreGet) {
    const follow = <T,>(query: () => Promise<T>, apply: (value: T) => void) =>
        new Promise<void>((resolve, reject) => {
            liveQuery(query).subscribe({
                next: (value) => { apply(value); resolve(); },
                error: (error) => {
                    console.error('Reading the database failed:', error);
                    get().showNotice('error', "Couldn't read your saved data. Please reload the app.");
                    reject(error);
                },
            });
        });

    return Promise.all([
        // Read together, so a balance never mixes new accounts with old transactions
        follow(
            () => db.transaction('r', db.accounts, db.transactions, () => Promise.all([dbHelpers.getAllAccounts(), dbHelpers.getAllTransactions()])),
            ([rows, transactions]) => {
                const accounts = deriveAccounts(rows, transactions);
                // Two devices can spend the same money while offline; say so when it shows up
                const before = new Map(get().accounts.map((a) => [a.id, a.balance]));
                const overdrawn = accounts.filter((a) => isBalanceRestricted(a) && a.balance < 0 && (before.get(a.id) ?? -1) >= 0);
                set({ accounts, transactions });
                if (overdrawn.length) {
                    get().showNotice('error', `Balance below zero: ${overdrawn.map((a) => a.name).join(', ')}. Entries from different devices may add up to more than was there.`);
                }
            }
        ),
        follow(dbHelpers.getAllCategories, (categories) => set({ categories })),
        follow(dbHelpers.getAllEvents, (events) => set({ events })),
        follow(dbHelpers.getAllMandates, (mandates) => set({ mandates })),
        follow(dbHelpers.getAllAuditTrails, (auditTrails) => set({ auditTrails })),
        follow(dbHelpers.getInvestmentLogs, (investmentLogs) => set({ investmentLogs })),
        follow(dbHelpers.getAllEventLogs, (eventLogs) => set({ eventLogs })),
        follow(dbHelpers.getAllEventPlans, (eventPlans) => set({ eventPlans })),
        follow(() => db.captured.where('status').equals('new').toArray(), (rows) => {
            set({ captured: rows.sort((a, b) => capturedDate(b).localeCompare(capturedDate(a))) });
        }),
        follow(() => db.settings.toArray(), (rows) => {
            adoptSharedSettings(rows);
            const rules = readRules(rows);
            if (JSON.stringify(rules) !== JSON.stringify(get().captureRules)) set({ captureRules: rules });
            const latest = readSharedSettings();
            const state = get();
            // Compare with the store, not localStorage: another tab of this browser has already updated that
            const changed = (Object.keys(latest) as (keyof typeof latest)[]).some((k) => JSON.stringify(latest[k]) !== JSON.stringify(state[k]));
            if (changed) set(latest);
        }),
    ]);
}

let initializePromise: Promise<void> | null = null;
let mandatesChecked = false;

export const useFinanceStore = create<FinanceState>()((set, get) => ({
    accounts: [],
    transactions: [],
    categories: [],
    events: [],
    mandates: [],
    auditTrails: [],
    investmentLogs: [],
    captured: [],
    captureRules: { accounts: {}, categories: {} },
    eventLogs: [],
    eventPlans: [],
    isInitialized: false,
    isBalanceHidden: localStorage.getItem('finance-privacy-mode') !== 'false', // Default to true if not set
    isAccountsBalanceHidden: localStorage.getItem('finance-accounts-privacy-mode') === 'true', // Default to false
    ...readSharedSettings(),
    isLocked: false, // Will be set in initialize
    notice: null,
    activeEventId: localStorage.getItem('finance-active-event-id'),
    setActiveEventId: (id) => {
        if (id) localStorage.setItem('finance-active-event-id', id);
        else localStorage.removeItem('finance-active-event-id');
        set({ activeEventId: id });
    },
    showNotice: (kind, message, action) => set({ notice: { kind, message, action } }),
    dismissNotice: () => set({ notice: null }),
    hasPasscode: security.hasPasscode(),
    useBiometrics: security.hasBiometricCredential(),

    setShowInvestmentAccounts: (show: boolean) => {
        saveSetting('finance-show-investment-accounts', String(show));
        set({ showInvestmentAccounts: show });
    },

    setShowAuditTrail: (show: boolean) => {
        saveSetting('finance-show-audit-trail', String(show));
        set({ showAuditTrail: show });
    },

    setPasscode: async (passcode: string | null) => {
        await security.setPasscode(passcode);
        set({ hasPasscode: security.hasPasscode(), useBiometrics: security.hasBiometricCredential() });
    },

    setUseBiometrics: async (use: boolean) => {
        if (use) await security.enableBiometrics(); // asks for fingerprint / face; throws if cancelled
        else security.disableBiometrics();
        localStorage.removeItem('finance-use-biometrics'); // old on/off flag that didn't check anything
        set({ useBiometrics: security.hasBiometricCredential() });
    },

    setIncomeIncludedAccountTypes: (types: string[]) => {
        saveSetting('finance-income-included-types', JSON.stringify(types));
        set({ incomeIncludedAccountTypes: types });
    },

    setExpenseIncludedAccountTypes: (types: string[]) => {
        saveSetting('finance-expense-included-types', JSON.stringify(types));
        set({ expenseIncludedAccountTypes: types });
    },

    unlockApp: async (passcode: string) => {
        const ok = await security.verifyPasscode(passcode);
        if (ok) set({ isLocked: false });
        return ok;
    },

    unlockWithBiometrics: async () => {
        const ok = await security.verifyBiometrics();
        if (ok) set({ isLocked: false });
        return ok;
    },

    lockApp: () => {
        if (security.hasPasscode()) {
            set({ isLocked: true });
        }
    },

    toggleAccountTypeVisibility: (type, group) => {
        set((state) => {
            // For 'other' type, use group-specific key
            const key = (type === 'other' && group) ? `${group}-other` : type;
            const isHidden = state.hiddenAccountTypes.includes(key);
            const newHiddenTypes = isHidden
                ? state.hiddenAccountTypes.filter((t) => t !== key)
                : [...state.hiddenAccountTypes, key];

            saveSetting('finance-hidden-account-types', JSON.stringify(newHiddenTypes));
            return { hiddenAccountTypes: newHiddenTypes };
        });
    },

    // Initialize: Load data from IndexedDB and migrate from localStorage if needed
    initialize: async () => {
        if (initializePromise) return initializePromise;
        initializePromise = (async () => {
        try {
            // First, try to migrate from localStorage
            await migrateFromLocalStorage();

            await security.upgradeLegacyPasscode();
            await convertLegacyAccounts();
            await moveBillImagesOut();
            await followDatabase(set, get);

            set({ isInitialized: true, isLocked: security.hasPasscode(), hasPasscode: security.hasPasscode() });

            console.log('Store initialized from IndexedDB');
        } catch (error) {
            console.error('Error initializing store:', error);
            set({ isInitialized: true, isLocked: security.hasPasscode() }); // Stay locked even on error
        }
        })();
        return initializePromise;
    },

    toggleBalanceHidden: () => {
        set((state) => {
            const newState = !state.isBalanceHidden;
            localStorage.setItem('finance-privacy-mode', newState.toString());
            return { isBalanceHidden: newState };
        });
    },

    setBalanceHidden: (hidden: boolean) => {
        localStorage.setItem('finance-privacy-mode', hidden.toString());
        set({ isBalanceHidden: hidden });
    },

    toggleAccountsBalanceHidden: () => {
        set((state) => {
            const newState = !state.isAccountsBalanceHidden;
            localStorage.setItem('finance-accounts-privacy-mode', newState.toString());
            return { isAccountsBalanceHidden: newState };
        });
    },

    toggleAccountReportInclusion: (id: string) => {
        set((state) => {
            const updatedAccounts = state.accounts.map((acc) => {
                if (acc.id !== id) return acc;
                // includeInReports is true by default (undefined = included)
                const currentlyIncluded = acc.includeInReports !== false;
                return { ...acc, includeInReports: !currentlyIncluded };
            });
            const account = updatedAccounts.find(a => a.id === id);
            if (account) {
                dbHelpers.updateAccount(id, { includeInReports: account.includeInReports }).catch(console.error);
            }
            return { accounts: updatedAccounts };
        });
    },

    toggleEventReportInclusion: (id: string) => {
        set((state) => {
            const updatedEvents = state.events.map((ev) => {
                if (ev.id !== id) return ev;
                const currentlyIncluded = ev.includeInReports !== false;
                return { ...ev, includeInReports: !currentlyIncluded };
            });
            const event = updatedEvents.find(e => e.id === id);
            if (event) {
                dbHelpers.updateEvent(id, { includeInReports: event.includeInReports }).catch(console.error);
            }
            return { events: updatedEvents };
        });
    },

    addAccount: (account) => {
        set((state) => {
            const order = state.accounts.length;
            const newAccount = withOpening({ ...account, order }, state.transactions);
            dbHelpers.addAccount(newAccount).catch(console.error);
            return { accounts: [...state.accounts, newAccount] };
        });
    },

    updateAccount: (id, updates) => {
        const previous = get().accounts.find((acc) => acc.id === id);
        // A typed-in balance (or new sections / account type) moves the opening figures, because the
        // balance itself is calculated from them plus the transactions
        if (previous && ('balance' in updates || 'sections' in updates || 'type' in updates)) {
            const { openingBalance, openingSections } = withOpening({ ...previous, ...updates }, get().transactions);
            updates = { ...updates, openingBalance, openingSections };
        }
        set((state) => ({
            accounts: state.accounts.map((acc) => (acc.id === id ? { ...acc, ...updates } : acc)),
        }));
        dbHelpers.updateAccount(id, updates).catch((error) => {
            console.error(error);
            get().showNotice('error', "Couldn't save the account change. Please reload and try again.");
        });

        // A balance typed in directly isn't explained by any transaction, so record it in the audit trail
        if (previous && updates.balance !== undefined && updates.balance !== previous.balance) {
            const auditTrail: AuditTrail = {
                id: crypto.randomUUID(),
                timestamp: new Date().toISOString(),
                action: 'update',
                entityType: 'account',
                entityId: id,
                details: {
                    previous: { name: previous.name, balance: previous.balance },
                    current: { name: previous.name, balance: updates.balance },
                },
                note: 'Balance edited manually',
            };
            set((state) => ({ auditTrails: [auditTrail, ...state.auditTrails] }));
            dbHelpers.addAuditTrail(auditTrail).catch(console.error);
        }
    },

    deleteAccount: (id) => {
        const state = get();
        const otherAccountIds = new Set(state.accounts.filter((a) => a.id !== id).map((a) => a.id));
        // Transfers between this account and another one stay, so the OTHER account's history
        // still explains its balance. Only this account's own entries are removed.
        const isSharedTransfer = (t: Transaction) =>
            t.type === 'transfer' &&
            ((t.accountId === id && !!t.toAccountId && otherAccountIds.has(t.toAccountId)) ||
                (t.toAccountId === id && otherAccountIds.has(t.accountId)));
        const removed = state.transactions.filter(
            (t) => (t.accountId === id || t.toAccountId === id) && !isSharedTransfer(t)
        );
        const removedIds = new Set(removed.map((t) => t.id));
        const orphanMandates = state.mandates.filter((m) => m.sourceAccountId === id || m.destinationAccountId === id);

        set({
            accounts: state.accounts.filter((acc) => acc.id !== id),
            transactions: state.transactions.filter((t) => !removedIds.has(t.id)),
            // Mandates pointing at a deleted account would otherwise create transfers to nowhere
            mandates: state.mandates.filter((m) => m.sourceAccountId !== id && m.destinationAccountId !== id),
            investmentLogs: state.investmentLogs.filter((l) => l.accountId !== id),
        });

        db.transaction('rw', [db.accounts, db.transactions, db.mandates, db.investmentLogs], async () => {
            await db.accounts.delete(id);
            await db.transactions.bulkDelete([...removedIds]);
            await db.bills.bulkDelete([...removedIds]);
            await db.mandates.bulkDelete(orphanMandates.map((m) => m.id));
            await db.investmentLogs.where('accountId').equals(id).delete();
        }).catch((error) => {
            console.error(error);
            get().showNotice('error', "Couldn't fully delete the account. Please reload the app to see what was saved.");
        });
    },

    addTransaction: (incoming) => {
        const { transaction, bill } = splitBill(incoming);
        const state = get();
        const check = validateTransaction(state.accounts, transaction);
        if (!check.ok) return check;

        const accounts = applyTransaction(state.accounts, transaction, 1);
        commitLedgerChange(set, get, {
            accounts,
            transactions: [...state.transactions, transaction],
            audit: makeAudit('create', transaction.id, undefined, transaction),
            changedAccounts: changedAccounts(state.accounts, accounts),
            putTransactions: [transaction],
            putBills: bill ? [bill] : undefined,
        });
        return ok();
    },

    editTransaction: (id, incoming) => {
        // The form sends the photo it shows; none means there's no photo (any stored one is removed)
        const { transaction: updatedTransaction, bill } = splitBill(incoming);
        const state = get();
        const oldTransaction = state.transactions.find((t) => t.id === id);
        if (!oldTransaction) return fail('This transaction no longer exists.');

        // Validate against balances as they'd be without the old version
        const reverted = applyTransaction(state.accounts, oldTransaction, -1);
        const check = validateTransaction(reverted, updatedTransaction, oldTransaction);
        if (!check.ok) return check;

        const accounts = applyTransaction(reverted, updatedTransaction, 1);
        commitLedgerChange(set, get, {
            accounts,
            transactions: state.transactions.map((t) => (t.id === id ? updatedTransaction : t)),
            audit: makeAudit('update', id, oldTransaction, updatedTransaction),
            changedAccounts: changedAccounts(state.accounts, accounts),
            putTransactions: [updatedTransaction],
            putBills: bill ? [bill] : undefined,
            deleteBillIds: !bill && (oldTransaction.hasBill || oldTransaction.billImage) ? [id] : undefined,
        });
        return ok();
    },

    deleteTransaction: (id) => {
        const state = get();
        const transaction = state.transactions.find((t) => t.id === id);
        if (!transaction) return fail('This transaction no longer exists.');

        const accounts = applyTransaction(state.accounts, transaction, -1);
        commitLedgerChange(set, get, {
            accounts,
            transactions: state.transactions.filter((t) => t.id !== id),
            audit: makeAudit('delete', id, transaction),
            changedAccounts: changedAccounts(state.accounts, accounts),
            deleteTransactionIds: [id],
            deleteBillIds: [id],
        });
        return ok();
    },

    restoreTransaction: (deleted, billImage) => {
        const { transaction, bill } = splitBill(billImage ? { ...deleted, billImage } : { ...deleted, hasBill: false });
        const state = get();
        if (state.transactions.some((t) => t.id === transaction.id)) return ok(); // already back
        // No balance check: this only puts back exactly what was there a moment ago
        const accounts = applyTransaction(state.accounts, transaction, 1);
        commitLedgerChange(set, get, {
            accounts,
            transactions: [...state.transactions, transaction],
            audit: { ...makeAudit('create', transaction.id, undefined, transaction), note: 'Restored with Undo' },
            changedAccounts: changedAccounts(state.accounts, accounts),
            putTransactions: [transaction],
            putBills: bill ? [bill] : undefined,
        });
        return ok();
    },

    getAccountBalance: (accountId) => {
        const account = get().accounts.find((acc) => acc.id === accountId);
        return account?.balance || 0;
    },

    addCategory: (category) => {
        set((state) => {
            const order = state.categories.length;
            const newCategory = { ...category, order };
            dbHelpers.addCategory(newCategory).catch(console.error);
            return { categories: [...state.categories, newCategory] };
        });
    },

    updateCategory: (id, updates) => {
        const state = get();
        const previous = state.categories.find((c) => c.id === id);
        const renamed = previous && updates.name !== undefined && updates.name !== previous.name;
        // Transactions store the category NAME, so a rename must carry over or history is orphaned
        const retagged = renamed
            ? state.transactions
                .filter((t) => t.category === previous.name && t.type === previous.type)
                .map((t) => ({ ...t, category: updates.name! }))
            : [];
        const retaggedById = new Map(retagged.map((t) => [t.id, t]));

        set({
            categories: state.categories.map((cat) => (cat.id === id ? { ...cat, ...updates } : cat)),
            ...(retagged.length ? { transactions: state.transactions.map((t) => retaggedById.get(t.id) ?? t) } : {}),
        });

        db.transaction('rw', [db.categories, db.transactions], async () => {
            await db.categories.update(id, updates);
            if (renamed) {
                await db.transactions.where('category').equals(previous.name)
                    .filter((t) => t.type === previous.type).modify({ category: updates.name });
            }
        }).catch((error) => {
            console.error(error);
            get().showNotice('error', "Couldn't save the category change. Please reload and try again.");
        });
    },

    deleteCategory: (id) => {
        set((state) => ({ categories: state.categories.filter((cat) => cat.id !== id) }));
        dbHelpers.deleteCategory(id).catch(console.error);
    },

    addEvent: (event) => {
        set((state) => {
            const order = state.events.length;
            const newEvent = { ...event, order };
            dbHelpers.addEvent(newEvent).catch(console.error);
            return { events: [...state.events, newEvent] };
        });
    },

    updateEvent: (id, updates) => {
        set((state) => ({
            events: state.events.map((evt) => (evt.id === id ? { ...evt, ...updates } : evt)),
        }));
        dbHelpers.updateEvent(id, updates).catch(console.error);
    },

    deleteEvent: (id) => {
        if (get().activeEventId === id) get().setActiveEventId(null);
        const state = get();
        const unlinkedTx = state.transactions.filter((t) => t.eventId === id).map((t) => ({ ...t, eventId: undefined }));
        // The event's manual logs become standalone logs (instead of disappearing from every screen);
        // its plan items only make sense with the event, so they're removed.
        const unlinkedLogs = state.eventLogs.filter((l) => l.eventId === id).map((l) => ({ ...l, eventId: undefined }));
        const planIds = state.eventPlans.filter((p) => p.eventId === id).map((p) => p.id);
        const txById = new Map(unlinkedTx.map((t) => [t.id, t]));
        const logById = new Map(unlinkedLogs.map((l) => [l.id, l]));

        set({
            events: state.events.filter((evt) => evt.id !== id),
            transactions: state.transactions.map((t) => txById.get(t.id) ?? t),
            eventLogs: state.eventLogs.map((l) => logById.get(l.id) ?? l),
            eventPlans: state.eventPlans.filter((p) => p.eventId !== id),
        });

        db.transaction('rw', [db.events, db.transactions, db.eventLogs, db.eventPlans], async () => {
            await db.events.delete(id);
            await db.transactions.where('eventId').equals(id).modify({ eventId: undefined });
            await db.eventLogs.where('eventId').equals(id).modify({ eventId: undefined });
            if (planIds.length) await db.eventPlans.bulkDelete(planIds);
        }).catch((error) => {
            console.error(error);
            get().showNotice('error', "Couldn't fully delete the event. Please reload the app to see what was saved.");
        });
    },

    getCreditCardStats: (accountId: string, asOfDate?: Date) => {
        const state = get();

        // Cached per (transactions, accounts) snapshot: any data change creates new arrays,
        // which invalidates the cache automatically. "Now" is bucketed per minute.
        let cache = ccStatsCache.get(state.transactions);
        if (!cache || cache.accounts !== state.accounts) {
            cache = { accounts: state.accounts, results: new Map() };
            ccStatsCache.set(state.transactions, cache);
        }
        const cacheKey = `${accountId}|${asOfDate ? asOfDate.getTime() : `now-${Math.floor(Date.now() / 60000)}`}`;
        const cached = cache.results.get(cacheKey);
        if (cached) return cached;

        const result = computeCreditCardStats(state.accounts, state.transactions, accountId, asOfDate);
        cache.results.set(cacheKey, result);
        return result;
    },

    importData: async (data: { accounts: Account[], transactions: Transaction[], categories: Category[], events?: Event[], mandates?: Mandate[], auditTrails?: AuditTrail[], investmentLogs?: InvestmentLog[], eventLogs?: EventLog[], eventPlans?: EventPlan[], bills?: Bill[], settings?: FinanceSettings }) => {
        try {
            // Old backups have no opening balances: work them out so the restored balances stay the same
            // Drop sync ownership marks, so a backup can be restored under any sign-in
            for (const rows of Object.values(data)) {
                if (!Array.isArray(rows)) continue;
                for (const row of rows as { owner?: string; realmId?: string }[]) { delete row.owner; delete row.realmId; }
            }
            const accounts = (data.accounts ?? []).map((a) => a.openingBalance === undefined ? withOpening(a, data.transactions ?? []) : a);
            // Replace everything inside one IndexedDB transaction: if any write fails,
            // nothing is cleared and the existing data stays intact. The store follows by itself.
            const tables = [db.accounts, db.transactions, db.categories, db.events, db.mandates, db.auditTrails, db.investmentLogs, db.eventLogs, db.eventPlans, db.bills];
            await db.transaction('rw', tables, async () => {
                await Promise.all(tables.map((t) => t.clear()));
                await db.accounts.bulkPut(accounts);
                await db.transactions.bulkPut(data.transactions ?? []);
                await db.categories.bulkPut(data.categories ?? []);
                await db.events.bulkPut(data.events ?? []);
                await db.mandates.bulkPut(data.mandates ?? []);
                await db.auditTrails.bulkPut(data.auditTrails ?? []);
                await db.investmentLogs.bulkPut(data.investmentLogs ?? []);
                await db.eventLogs.bulkPut(data.eventLogs ?? []);
                await db.eventPlans.bulkPut(data.eventPlans ?? []);
                await db.bills.bulkPut(data.bills ?? []);
            });
            await moveBillImagesOut(); // older backups keep photos inside transactions

            if (data.settings) {
                restoreSettings(data.settings);
                set({
                    ...readSharedSettings(),
                    isBalanceHidden: localStorage.getItem('finance-privacy-mode') !== 'false',
                    isAccountsBalanceHidden: localStorage.getItem('finance-accounts-privacy-mode') === 'true',
                });
            }
        } catch (error) {
            console.error('Error importing data:', error);
            throw error; // let the caller show a failure instead of "restored successfully"
        }
    },

    addMandate: (mandate) => {
        set((state) => {
            const order = state.mandates.length;
            const newMandate = { ...mandate, order };
            dbHelpers.addMandate(newMandate).catch(console.error);
            return { mandates: [...state.mandates, newMandate] };
        });
    },

    updateMandate: (id, updates) => {
        set((state) => ({
            mandates: state.mandates.map((m) => (m.id === id ? { ...m, ...updates } : m)),
        }));
        dbHelpers.updateMandate(id, updates).catch(console.error);
    },

    deleteMandate: (id) => {
        set((state) => ({ mandates: state.mandates.filter((m) => m.id !== id) }));
        dbHelpers.deleteMandate(id).catch(console.error);
    },

    checkAndRunMandates: async () => {
        // Auto-run only once per app load; avoids duplicate transfers if called twice (e.g. React StrictMode)
        if (mandatesChecked) return;
        mandatesChecked = true;
        const state = get();
        const today = new Date();

        // Run any mandate whose day has arrived this month (not only on the exact day),
        // so a mandate isn't silently missed when the app wasn't opened on that day.
        const dueDay = (m: Mandate) => clampDayToMonth(today.getFullYear(), today.getMonth(), m.dayOfMonth);
        const mandatesToRun = state.mandates.filter((m) => isMandateDue(m, today));

        if (mandatesToRun.length === 0) return;

        const failures: string[] = [];
        for (const mandate of mandatesToRun) {
            const scheduled = new Date(today.getFullYear(), today.getMonth(), dueDay(mandate), 12);
            const result = await get().runMandate(mandate.id, getLocalYYYYMMDD(scheduled), scheduled.toISOString());
            if (!result.ok) failures.push(`"${mandate.description}": ${result.error}`);
        }
        // A mandate that couldn't run stays pending and will be retried next time the app opens
        if (failures.length) {
            get().showNotice('error', `Mandate couldn't run. ${failures.join(' ')}`);
        }
    },

    runMandate: async (id, runDate, transactionDate) => {
        const state = get();
        const mandate = state.mandates.find(m => m.id === id);
        if (!mandate) return fail('This mandate no longer exists.');

        const targetDateString = runDate ?? getNextMandateExecutionDateStr(mandate);

        const paymentId = mandatePaymentId(mandate.id, targetDateString);
        if (state.transactions.some((t) => t.id === paymentId)) {
            // Already paid, e.g. by another device
            if (!runDate) return fail('It has already been paid for that month.');
            if (!mandate.lastRunDate || mandate.lastRunDate < targetDateString) {
                get().updateMandate(mandate.id, { lastRunDate: targetDateString });
            }
            return ok();
        }

        // Create transaction: a transfer, or a recurring expense / income
        const transaction = mandateTransaction(mandate, paymentId, transactionDate ?? new Date().toISOString());

        // Add transaction (this handles balances). If it's not allowed, the mandate is NOT marked as run.
        const result = get().addTransaction(transaction);
        if (!result.ok) return result;

        // Update mandate lastRunDate
        get().updateMandate(mandate.id, { lastRunDate: targetDateString });

        // If destination is a Loan account, reduce EMIs left
        const destAccount = get().accounts.find(a => a.id === mandate.destinationAccountId);
        if (destAccount?.type === 'loan' && destAccount.loanDetails) {
            const currentEmis = destAccount.loanDetails.emisLeft;
            if (currentEmis > 0) {
                get().updateAccount(destAccount.id, {
                    loanDetails: {
                        ...destAccount.loanDetails,
                        emisLeft: currentEmis - 1
                    }
                });
            }
        }
        return ok();
    },

    skipMandate: async (id) => {
        const state = get();
        const mandate = state.mandates.find(m => m.id === id);
        if (!mandate) return;

        const targetDateString = getNextMandateExecutionDateStr(mandate);
        get().updateMandate(id, { lastSkippedDate: targetDateString });
    },

    addInvestmentLog: (log) => {
        set((state) => ({ investmentLogs: [log, ...state.investmentLogs] }));
        dbHelpers.addInvestmentLog(log).catch(console.error);
    },

    recordInvestmentValues: async (values, date) => {
        const logs: InvestmentLog[] = values
            .filter((v) => Number.isFinite(v.value) && v.value >= 0)
            .map((v) => ({ id: crypto.randomUUID(), accountId: v.accountId, date, type: 'value', amount: Math.round(v.value * 100) / 100 }));
        if (!logs.length) return fail('Enter at least one value.');
        try {
            await db.investmentLogs.bulkAdd(logs);
        } catch (e) {
            console.error(e);
            return fail('The values could not be saved. Nothing was changed.');
        }
        set((state) => ({ investmentLogs: [...logs, ...state.investmentLogs] }));
        return ok();
    },

    captureMessage: async (text, source) => {
        const parsed = parseMessage(text);
        if (!parsed) return { result: 'unreadable' };
        const receivedAt = new Date().toISOString();
        try {
            return await db.transaction('rw', db.captured, async () => {
                const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
                const recent = await db.captured.where('receivedAt').above(since).toArray();
                const decision = decideCapture(recent, text, parsed, receivedAt);
                if (decision.action === 'duplicate') return { result: 'duplicate', item: decision.of } as CaptureOutcome;
                if (decision.action === 'merge') {
                    const item = { ...decision.into, parsed: mergeParsed(decision.into.parsed, parsed), text: `${decision.into.text}\n\n${text}` };
                    await db.captured.put(item);
                    return { result: 'merged', item } as CaptureOutcome;
                }
                const item: CapturedMessage = { id: crypto.randomUUID(), text, source, receivedAt, parsed, status: 'new' };
                await db.captured.add(item);
                // Reviewed ones are kept a month, to recognise the same message arriving again
                const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
                await db.captured.where('receivedAt').below(monthAgo).filter((c) => c.status !== 'new').delete();
                return { result: 'added', item } as CaptureOutcome;
            });
        } catch (e) {
            console.error(e);
            return { result: 'unreadable' };
        }
    },

    addCaptured: async (id, choice) => {
        const item = await db.captured.get(id);
        if (!item || item.status !== 'new') return fail('This payment was already reviewed.');
        const transactionId = crypto.randomUUID();
        const result = get().addTransaction({
            id: transactionId,
            type: item.parsed.kind,
            accountId: choice.accountId,
            amount: item.parsed.amount,
            category: choice.category,
            date: choice.date,
            note: choice.note.trim() || undefined,
        });
        if (!result.ok) return result;
        await db.captured.update(id, { status: 'added', transactionId });
        // Remember the choices for next time
        const rules = get().captureRules;
        const accounts = { ...rules.accounts, [accountKey(item.parsed)]: choice.accountId };
        saveSetting(CAPTURE_ACCOUNTS_KEY, JSON.stringify(accounts));
        const party = partyKey(item.parsed.party);
        let categories = rules.categories;
        if (party) {
            categories = { ...categories, [`${item.parsed.kind}:${party}`]: choice.category };
            saveSetting(CAPTURE_CATEGORIES_KEY, JSON.stringify(categories));
        }
        set({ captureRules: { accounts, categories } });
        return ok();
    },

    addStatementLines: (cardId, lines) => {
        if (get().accounts.find((a) => a.id === cardId)?.type !== 'credit') return fail('Statements can be added to credit cards only.');
        const ids: string[] = [];
        for (const line of lines) {
            const id = crypto.randomUUID();
            const result = get().addTransaction({
                id,
                type: line.kind === 'refund' ? 'income' : 'expense',
                ...(line.kind === 'refund' ? { isRefund: true } : {}),
                accountId: cardId,
                amount: line.amount,
                category: line.category,
                date: line.date,
                note: line.description,
            });
            if (!result.ok) {
                ids.forEach((added) => get().deleteTransaction(added));
                return result;
            }
            ids.push(id);
        }
        // Remember the categories that were chosen, not the ones filled in as a fallback
        const chosen = lines.filter((l) => l.remember && partyKey(l.description));
        if (chosen.length) {
            const rules = get().captureRules;
            const categories = { ...rules.categories, ...Object.fromEntries(chosen.map((l) => [`expense:${partyKey(l.description)}`, l.category])) };
            saveSetting(CAPTURE_CATEGORIES_KEY, JSON.stringify(categories));
            set({ captureRules: { ...rules, categories } });
        }
        return { ok: true, ids };
    },

    dismissCaptured: async (id) => {
        await db.captured.update(id, { status: 'dismissed' });
    },

    deleteInvestmentLog: (id, reason) => {
        const state = get();
        const log = state.investmentLogs.find(l => l.id === id);
        if (!log) return;

        // Remove from state
        set((state) => ({ investmentLogs: state.investmentLogs.filter(l => l.id !== id) }));

        // Create Audit Trail
        const auditTrail: AuditTrail = {
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            action: 'delete',
            entityType: 'investment-log',
            entityId: id,
            details: { previous: log },
            note: reason
        };

        set((state) => ({ auditTrails: [auditTrail, ...state.auditTrails] }));
        dbHelpers.addAuditTrail(auditTrail).catch(console.error);

        // Remove from DB
        dbHelpers.deleteInvestmentLog(id).catch(console.error);
    },

    reorderList: (type, newOrderIds) => {
        const state = get();
        const items = state[type] as { id: string; order?: number }[];

        // Create a map for O(1) lookups
        const idToOrder = new Map<string, number>();
        newOrderIds.forEach((id, index) => {
            idToOrder.set(id, index);
        });

        // Update items with new order values
        // We only update items that are part of the reordered list to avoid touching others
        // But for safety, if we are reordering a full list, we just map everything.
        // The previous logic was: "Only process items that are in the newOrderIds list"

        const updatedItems = items.map(item => {
            if (idToOrder.has(item.id)) {
                return { ...item, order: idToOrder.get(item.id) };
            }
            return item;
        });

        set({ [type]: updatedItems } as Partial<FinanceState>);

        // Update DB
        newOrderIds.forEach((id, index) => {
            if (type === 'accounts') dbHelpers.updateAccount(id, { order: index }).catch(console.error);
            else if (type === 'categories') dbHelpers.updateCategory(id, { order: index }).catch(console.error);
            else if (type === 'events') dbHelpers.updateEvent(id, { order: index }).catch(console.error);
            else if (type === 'mandates') dbHelpers.updateMandate(id, { order: index }).catch(console.error);
        });
    },

    addEventLog: (log) => {
        set((state) => ({ eventLogs: [log, ...state.eventLogs] }));
        dbHelpers.addEventLog(log).catch(console.error);
    },

    updateEventLog: (id, updates) => {
        set((state) => ({
            eventLogs: state.eventLogs.map((log) => (log.id === id ? { ...log, ...updates } : log)),
        }));
        dbHelpers.updateEventLog(id, updates).catch(console.error);
    },

    deleteEventLog: (id) => {
        set((state) => ({ eventLogs: state.eventLogs.filter((log) => log.id !== id) }));
        dbHelpers.deleteEventLog(id).catch(console.error);
    },

    addEventPlan: (plan) => {
        set((state) => ({ eventPlans: [plan, ...state.eventPlans] }));
        dbHelpers.addEventPlan(plan).catch(console.error);
    },

    updateEventPlan: (id, updates) => {
        set((state) => ({
            eventPlans: state.eventPlans.map((p) => (p.id === id ? { ...p, ...updates } : p)),
        }));
        dbHelpers.updateEventPlan(id, updates).catch(console.error);
    },

    deleteEventPlan: (id) => {
        set((state) => ({ eventPlans: state.eventPlans.filter((p) => p.id !== id) }));
        dbHelpers.deleteEventPlan(id).catch(console.error);
    },

    setReportSortBy: (sortBy) => {
        saveSetting('finance-report-sort-by', sortBy);
        set({ reportSortBy: sortBy });
    },

    setShowManualInReport: (show) => {
        saveSetting('finance-show-manual-in-report', String(show));
        set({ showManualInReport: show });
    },

    setShowCategorySummaryInReport: (show) => {
        saveSetting('finance-show-category-summary', String(show));
        set({ showCategorySummaryInReport: show });
    },

    setShowBudgetAndLimitsInReport: (show) => {
        saveSetting('finance-show-budget-limits-in-report', String(show));
        set({ showBudgetAndLimitsInReport: show });
    },

    setPdfIncludeCharts: (show) => {
        saveSetting('finance-pdf-include-charts', String(show));
        set({ pdfIncludeCharts: show });
    },

    setPdfIncludeAccountSummary: (show) => {
        saveSetting('finance-pdf-include-account-summary', String(show));
        set({ pdfIncludeAccountSummary: show });
    },

    setPdfIncludeTransactions: (show) => {
        saveSetting('finance-pdf-include-transactions', String(show));
        set({ pdfIncludeTransactions: show });
    },

    setPdfIncludeEventSummary: (show) => {
        saveSetting('finance-pdf-include-event-summary', String(show));
        set({ pdfIncludeEventSummary: show });
    },

    setAutoMonthlyReport: (on) => {
        saveSetting('finance-auto-monthly-report', String(on));
        set({ autoMonthlyReport: on });
    },

    setShowEventsAndLogsInReport: (show) => {
        saveSetting('finance-show-events-in-report', String(show));
        saveSetting('finance-show-logs-in-report', String(show));
        set({ showEventsInReport: show, showLogsInReport: show });
    },

    setAccountOrderMode: (mode) => {
        saveSetting('finance-account-order-mode', mode);
        set({ accountOrderMode: mode });
    },

    setAccountTypeOrder: (order) => {
        saveSetting('finance-account-type-order', JSON.stringify(order));
        set({ accountTypeOrder: order });
    },

    reorderAccountTypes: (newOrder) => {
        saveSetting('finance-account-type-order', JSON.stringify(newOrder));
        set({ accountTypeOrder: newOrder });
    },
}));
