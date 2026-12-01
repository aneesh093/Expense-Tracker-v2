import { create } from 'zustand';
import { type Account, type AccountType, type AccountOrderMode, type Transaction, type Category, type Event, type Mandate, type AuditTrail, type InvestmentLog, type EventLog, type EventPlan, type FinanceSettings } from '../types';
import { db, dbHelpers, migrateFromLocalStorage } from '../lib/db';
import { computeCreditCardStats, type CreditCardStats } from '../lib/creditCard';
import { getLocalYYYYMMDD, clampDayToMonth, getNextMandateExecutionDateStr } from '../lib/mandateDates';
import { applyTransaction, validateTransaction, changedAccounts, ok, fail, type TxResult } from '../lib/ledger';

// Credit card stats cache, keyed by the transactions array (a new array on every change)
const ccStatsCache = new WeakMap<Transaction[], { accounts: Account[]; results: Map<string, CreditCardStats> }>();

export const DEFAULT_ACCOUNT_TYPE_ORDER: AccountType[] = ['savings', 'credit', 'cash', 'fixed-deposit', 'online-wallet', 'loan', 'stock', 'mutual-fund', 'land', 'insurance', 'other'];


// Audit entries copy whole transactions; drop the (potentially large) base64 bill image
// so every edit doesn't duplicate megabytes of image data into the audit table.
const stripBillImage = (t: Transaction): Transaction => {
    if (!t.billImage) return t;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { billImage, ...rest } = t;
    return rest;
};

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
    allowIndividualEventExport: boolean;
    showInvestmentAccounts: boolean;
    showAuditTrail: boolean;
    isLocked: boolean;
    // A message for the user (e.g. a save that failed, a mandate that couldn't run)
    notice: { kind: 'error' | 'info'; message: string } | null;
    // The event new transactions are added to automatically ("I'm in Bangalore now")
    activeEventId: string | null;
    setActiveEventId: (id: string | null) => void;
    showNotice: (kind: 'error' | 'info', message: string) => void;
    dismissNotice: () => void;
    passcode: string | null;
    useBiometrics: boolean;

    // Initialize store from IndexedDB
    initialize: () => Promise<void>;

    setShowInvestmentAccounts: (show: boolean) => void;
    setShowAuditTrail: (show: boolean) => void;
    setPasscode: (passcode: string | null) => void;
    setUseBiometrics: (use: boolean) => void;
    unlockApp: (passcode: string) => boolean;
    lockApp: () => void;

    addInvestmentLog: (log: InvestmentLog) => void;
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

    importData: (data: { accounts: Account[], transactions: Transaction[], categories: Category[], events?: Event[], mandates?: Mandate[], auditTrails?: AuditTrail[], investmentLogs?: InvestmentLog[], eventLogs?: EventLog[], eventPlans?: EventPlan[], settings?: FinanceSettings }) => Promise<void>;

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
    isAccountTypeHidden: (type: AccountType, group?: 'banking' | 'investment') => boolean;

    reportSortBy: 'date' | 'amount';
    setReportSortBy: (sortBy: 'date' | 'amount') => void;
    accountOrderMode: AccountOrderMode;
    setAccountOrderMode: (mode: AccountOrderMode) => void;
    accountTypeOrder: string[];
    setAccountTypeOrder: (order: string[]) => void;
    reorderAccountTypes: (newOrder: string[]) => void;
    setShowEventsInReport: (show: boolean) => void;
    setShowLogsInReport: (show: boolean) => void;
    setShowManualInReport: (show: boolean) => void;
    setShowCategorySummaryInReport: (show: boolean) => void;
    setShowBudgetAndLimitsInReport: (show: boolean) => void;
    setPdfIncludeCharts: (show: boolean) => void;
    setPdfIncludeAccountSummary: (show: boolean) => void;
    setPdfIncludeTransactions: (show: boolean) => void;
    setPdfIncludeEventSummary: (show: boolean) => void;
    setAllowIndividualEventExport: (allow: boolean) => void;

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
    }
) {
    const before = get();
    const snapshot = { accounts: before.accounts, transactions: before.transactions, auditTrails: before.auditTrails };

    set({
        accounts: change.accounts,
        transactions: change.transactions,
        auditTrails: [change.audit, ...before.auditTrails],
    });

    db.transaction('rw', [db.transactions, db.accounts, db.auditTrails], async () => {
        if (change.putTransactions?.length) await db.transactions.bulkPut(change.putTransactions);
        if (change.deleteTransactionIds?.length) await db.transactions.bulkDelete(change.deleteTransactionIds);
        if (change.changedAccounts.length) await db.accounts.bulkPut(change.changedAccounts);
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
    eventLogs: [],
    eventPlans: [],
    isInitialized: false,
    isBalanceHidden: localStorage.getItem('finance-privacy-mode') !== 'false', // Default to true if not set
    isAccountsBalanceHidden: localStorage.getItem('finance-accounts-privacy-mode') === 'true', // Default to false
    hiddenAccountTypes: JSON.parse(localStorage.getItem('finance-hidden-account-types') || '["credit","land","insurance"]'),
    reportSortBy: (localStorage.getItem('finance-report-sort-by') as 'date' | 'amount') || 'date',
    accountOrderMode: (localStorage.getItem('finance-account-order-mode') as AccountOrderMode) || 'custom',
    accountTypeOrder: (() => {
        try {
            const stored = localStorage.getItem('finance-account-type-order');
            return stored ? JSON.parse(stored) : DEFAULT_ACCOUNT_TYPE_ORDER;
        } catch {
            return DEFAULT_ACCOUNT_TYPE_ORDER;
        }
    })(),
    showEventsInReport: localStorage.getItem('finance-show-events-in-report') !== 'false',
    showLogsInReport: localStorage.getItem('finance-show-logs-in-report') !== 'false',
    showManualInReport: localStorage.getItem('finance-show-manual-in-report') !== 'false',
    showCategorySummaryInReport: localStorage.getItem('finance-show-category-summary') !== 'false',
    showBudgetAndLimitsInReport: localStorage.getItem('finance-show-budget-limits-in-report') !== 'false',
    pdfIncludeCharts: localStorage.getItem('finance-pdf-include-charts') !== 'false',
    pdfIncludeAccountSummary: localStorage.getItem('finance-pdf-include-account-summary') !== 'false',
    pdfIncludeTransactions: localStorage.getItem('finance-pdf-include-transactions') !== 'false',
    pdfIncludeEventSummary: localStorage.getItem('finance-pdf-include-event-summary') !== 'false',
    allowIndividualEventExport: localStorage.getItem('finance-allow-individual-event-export') === 'true',
    showInvestmentAccounts: localStorage.getItem('finance-show-investment-accounts') !== 'false', // Default true
    showAuditTrail: localStorage.getItem('finance-show-audit-trail') !== 'false', // Default true
    isLocked: false, // Will be set in initialize
    notice: null,
    activeEventId: localStorage.getItem('finance-active-event-id'),
    setActiveEventId: (id) => {
        if (id) localStorage.setItem('finance-active-event-id', id);
        else localStorage.removeItem('finance-active-event-id');
        set({ activeEventId: id });
    },
    showNotice: (kind, message) => set({ notice: { kind, message } }),
    dismissNotice: () => set({ notice: null }),
    passcode: localStorage.getItem('finance-passcode'),
    useBiometrics: localStorage.getItem('finance-use-biometrics') === 'true',
    incomeIncludedAccountTypes: JSON.parse(localStorage.getItem('finance-income-included-types') || '["savings","cash","credit","fixed-deposit","stock","mutual-fund","online-wallet","land","insurance","loan","other"]'),
    expenseIncludedAccountTypes: JSON.parse(localStorage.getItem('finance-expense-included-types') || '["savings","cash","credit","fixed-deposit","stock","mutual-fund","online-wallet","land","insurance","loan","other"]'),

    setShowInvestmentAccounts: (show: boolean) => {
        localStorage.setItem('finance-show-investment-accounts', String(show));
        set({ showInvestmentAccounts: show });
    },

    setShowAuditTrail: (show: boolean) => {
        localStorage.setItem('finance-show-audit-trail', String(show));
        set({ showAuditTrail: show });
    },

    setPasscode: (passcode: string | null) => {
        if (passcode) localStorage.setItem('finance-passcode', passcode);
        else localStorage.removeItem('finance-passcode');
        set({ passcode });
    },

    setUseBiometrics: (use: boolean) => {
        localStorage.setItem('finance-use-biometrics', String(use));
        set({ useBiometrics: use });
    },

    setIncomeIncludedAccountTypes: (types: string[]) => {
        localStorage.setItem('finance-income-included-types', JSON.stringify(types));
        set({ incomeIncludedAccountTypes: types });
    },

    setExpenseIncludedAccountTypes: (types: string[]) => {
        localStorage.setItem('finance-expense-included-types', JSON.stringify(types));
        set({ expenseIncludedAccountTypes: types });
    },

    unlockApp: (passcode: string) => {
        const state = get();
        if (state.passcode === passcode) {
            set({ isLocked: false });
            return true;
        }
        return false;
    },

    lockApp: () => {
        if (get().passcode) {
            set({ isLocked: true });
        }
    },

    isAccountTypeHidden: (type, group) => {
        const state = get();
        // For 'other' type, check group-specific key
        if (type === 'other' && group) {
            return state.hiddenAccountTypes.includes(`${group}-other`);
        }
        // For all other types, check the type directly
        return state.hiddenAccountTypes.includes(type);
    },

    toggleAccountTypeVisibility: (type, group) => {
        set((state) => {
            // For 'other' type, use group-specific key
            const key = (type === 'other' && group) ? `${group}-other` : type;
            const isHidden = state.hiddenAccountTypes.includes(key);
            const newHiddenTypes = isHidden
                ? state.hiddenAccountTypes.filter((t) => t !== key)
                : [...state.hiddenAccountTypes, key];

            localStorage.setItem('finance-hidden-account-types', JSON.stringify(newHiddenTypes));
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

            // Load all data from IndexedDB
            const [accounts, transactions, categories, events, mandates, auditTrails, investmentLogs, eventLogs, eventPlans] = await Promise.all([
                dbHelpers.getAllAccounts(),
                dbHelpers.getAllTransactions(),
                dbHelpers.getAllCategories(),
                dbHelpers.getAllEvents(),
                dbHelpers.getAllMandates(),
                dbHelpers.getAllAuditTrails(),
                dbHelpers.getInvestmentLogs(),
                dbHelpers.getAllEventLogs(),
                dbHelpers.getAllEventPlans()
            ]);

            set({
                accounts,
                transactions,
                categories,
                events,
                mandates,
                auditTrails,
                investmentLogs,
                eventLogs,
                eventPlans,
                isInitialized: true,
                isBalanceHidden: localStorage.getItem('finance-privacy-mode') !== 'false',
                isAccountsBalanceHidden: localStorage.getItem('finance-accounts-privacy-mode') === 'true',
                reportSortBy: (localStorage.getItem('finance-report-sort-by') as 'date' | 'amount') || 'date',
                accountOrderMode: (localStorage.getItem('finance-account-order-mode') as AccountOrderMode) || 'custom',
                accountTypeOrder: (() => {
                    try {
                        const stored = localStorage.getItem('finance-account-type-order');
                        return stored ? JSON.parse(stored) : DEFAULT_ACCOUNT_TYPE_ORDER;
                    } catch {
                        return DEFAULT_ACCOUNT_TYPE_ORDER;
                    }
                })(),
                isLocked: !!localStorage.getItem('finance-passcode')
            });

            console.log('Store initialized from IndexedDB');
        } catch (error) {
            console.error('Error initializing store:', error);
            set({ isInitialized: true }); // Mark as initialized even on error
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
            const newAccount = { ...account, order };
            dbHelpers.addAccount(newAccount).catch(console.error);
            return { accounts: [...state.accounts, newAccount] };
        });
    },

    updateAccount: (id, updates) => {
        const previous = get().accounts.find((acc) => acc.id === id);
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
            await db.mandates.bulkDelete(orphanMandates.map((m) => m.id));
            await db.investmentLogs.where('accountId').equals(id).delete();
        }).catch((error) => {
            console.error(error);
            get().showNotice('error', "Couldn't fully delete the account. Please reload the app to see what was saved.");
        });
    },

    addTransaction: (transaction) => {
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
        });
        return ok();
    },

    editTransaction: (id, updatedTransaction) => {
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
            if (retagged.length) await db.transactions.bulkPut(retagged);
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
            if (unlinkedTx.length) await db.transactions.bulkPut(unlinkedTx);
            if (unlinkedLogs.length) await db.eventLogs.bulkPut(unlinkedLogs);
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

    importData: async (data: { accounts: Account[], transactions: Transaction[], categories: Category[], events?: Event[], mandates?: Mandate[], auditTrails?: AuditTrail[], investmentLogs?: InvestmentLog[], eventLogs?: EventLog[], eventPlans?: EventPlan[], settings?: FinanceSettings }) => {
        try {
            // Replace everything inside one IndexedDB transaction: if any write fails,
            // nothing is cleared and the existing data stays intact.
            const tables = [db.accounts, db.transactions, db.categories, db.events, db.mandates, db.auditTrails, db.investmentLogs, db.eventLogs, db.eventPlans];
            await db.transaction('rw', tables, async () => {
                await Promise.all(tables.map((t) => t.clear()));
                if (data.accounts?.length) await db.accounts.bulkPut(data.accounts);
                if (data.transactions?.length) await db.transactions.bulkPut(data.transactions);
                if (data.categories?.length) await db.categories.bulkPut(data.categories);
                if (data.events?.length) await db.events.bulkPut(data.events);
                if (data.mandates?.length) await db.mandates.bulkPut(data.mandates);
                if (data.auditTrails?.length) await db.auditTrails.bulkPut(data.auditTrails);
                if (data.investmentLogs?.length) await db.investmentLogs.bulkPut(data.investmentLogs);
                if (data.eventLogs?.length) await db.eventLogs.bulkPut(data.eventLogs);
                if (data.eventPlans?.length) await db.eventPlans.bulkPut(data.eventPlans);
            });

            // Update state
            set({
                accounts: data.accounts || [],
                transactions: data.transactions || [],
                categories: data.categories || [],
                events: data.events || [],
                mandates: data.mandates || [],
                auditTrails: data.auditTrails || [],
                investmentLogs: data.investmentLogs || [],
                eventLogs: data.eventLogs || [],
                eventPlans: data.eventPlans || []
            });

            // Restore settings if present
            if (data.settings) {
                const settings = data.settings;

                if (settings.isBalanceHidden !== undefined) {
                    localStorage.setItem('finance-privacy-mode', settings.isBalanceHidden.toString());
                }
                if (settings.isAccountsBalanceHidden !== undefined) {
                    localStorage.setItem('finance-accounts-privacy-mode', settings.isAccountsBalanceHidden.toString());
                }
                if (settings.hiddenAccountTypes !== undefined) {
                    localStorage.setItem('finance-hidden-account-types', JSON.stringify(settings.hiddenAccountTypes));
                }
                if (settings.reportSortBy !== undefined) {
                    localStorage.setItem('finance-report-sort-by', settings.reportSortBy);
                }
                if (settings.accountOrderMode !== undefined) {
                    localStorage.setItem('finance-account-order-mode', settings.accountOrderMode);
                }
                if (settings.accountTypeOrder !== undefined) {
                    localStorage.setItem('finance-account-type-order', JSON.stringify(settings.accountTypeOrder));
                }
                if (settings.showEventsInReport !== undefined) {
                    localStorage.setItem('finance-show-events-in-report', String(settings.showEventsInReport));
                }
                if (settings.showLogsInReport !== undefined) {
                    localStorage.setItem('finance-show-logs-in-report', String(settings.showLogsInReport));
                }
                if (settings.showManualInReport !== undefined) {
                    localStorage.setItem('finance-show-manual-in-report', String(settings.showManualInReport));
                }
                if (settings.showCategorySummaryInReport !== undefined) {
                    localStorage.setItem('finance-show-category-summary', String(settings.showCategorySummaryInReport));
                }
                if (settings.showBudgetAndLimitsInReport !== undefined) {
                    localStorage.setItem('finance-show-budget-limits-in-report', String(settings.showBudgetAndLimitsInReport));
                }
                if (settings.pdfIncludeCharts !== undefined) {
                    localStorage.setItem('finance-pdf-include-charts', String(settings.pdfIncludeCharts));
                }
                if (settings.pdfIncludeAccountSummary !== undefined) {
                    localStorage.setItem('finance-pdf-include-account-summary', String(settings.pdfIncludeAccountSummary));
                }
                if (settings.pdfIncludeTransactions !== undefined) {
                    localStorage.setItem('finance-pdf-include-transactions', String(settings.pdfIncludeTransactions));
                }
                if (settings.pdfIncludeEventSummary !== undefined) {
                    localStorage.setItem('finance-pdf-include-event-summary', String(settings.pdfIncludeEventSummary));
                }
                if (settings.allowIndividualEventExport !== undefined) {
                    localStorage.setItem('finance-allow-individual-event-export', String(settings.allowIndividualEventExport));
                }
                if (settings.autoBackupEnabled !== undefined) {
                    localStorage.setItem('auto-backup-enabled', String(settings.autoBackupEnabled));
                }
                if (settings.showInvestmentAccounts !== undefined) {
                    localStorage.setItem('finance-show-investment-accounts', String(settings.showInvestmentAccounts));
                }
                if (settings.showAuditTrail !== undefined) {
                    localStorage.setItem('finance-show-audit-trail', String(settings.showAuditTrail));
                }
                if (settings.incomeIncludedAccountTypes !== undefined) {
                    localStorage.setItem('finance-income-included-types', JSON.stringify(settings.incomeIncludedAccountTypes));
                }
                if (settings.expenseIncludedAccountTypes !== undefined) {
                    localStorage.setItem('finance-expense-included-types', JSON.stringify(settings.expenseIncludedAccountTypes));
                }

                // Update store state with new settings
                set((state) => ({
                    ...state,
                    isBalanceHidden: settings.isBalanceHidden ?? state.isBalanceHidden,
                    isAccountsBalanceHidden: settings.isAccountsBalanceHidden ?? state.isAccountsBalanceHidden,
                    hiddenAccountTypes: settings.hiddenAccountTypes ?? state.hiddenAccountTypes,
                    reportSortBy: settings.reportSortBy ?? state.reportSortBy,
                    accountOrderMode: settings.accountOrderMode ?? state.accountOrderMode,
                    accountTypeOrder: settings.accountTypeOrder ?? state.accountTypeOrder,
                    showEventsInReport: settings.showEventsInReport ?? state.showEventsInReport,
                    showLogsInReport: settings.showLogsInReport ?? state.showLogsInReport,
                    showManualInReport: settings.showManualInReport ?? state.showManualInReport,
                    showCategorySummaryInReport: settings.showCategorySummaryInReport ?? state.showCategorySummaryInReport,
                    showBudgetAndLimitsInReport: settings.showBudgetAndLimitsInReport ?? state.showBudgetAndLimitsInReport,
                    pdfIncludeCharts: settings.pdfIncludeCharts ?? state.pdfIncludeCharts,
                    pdfIncludeAccountSummary: settings.pdfIncludeAccountSummary ?? state.pdfIncludeAccountSummary,
                    pdfIncludeTransactions: settings.pdfIncludeTransactions ?? state.pdfIncludeTransactions,
                    pdfIncludeEventSummary: settings.pdfIncludeEventSummary ?? state.pdfIncludeEventSummary,
                    allowIndividualEventExport: settings.allowIndividualEventExport ?? state.allowIndividualEventExport,
                    showInvestmentAccounts: settings.showInvestmentAccounts ?? state.showInvestmentAccounts,
                    showAuditTrail: settings.showAuditTrail ?? state.showAuditTrail,
                    incomeIncludedAccountTypes: settings.incomeIncludedAccountTypes ?? state.incomeIncludedAccountTypes,
                    expenseIncludedAccountTypes: settings.expenseIncludedAccountTypes ?? state.expenseIncludedAccountTypes,
                }));
            }

            console.log('Data imported successfully');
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
        const currentDay = today.getDate();
        const dateString = getLocalYYYYMMDD(today);
        const currentMonthYear = dateString.substring(0, 7); // YYYY-MM

        // Run any mandate whose day has arrived this month (not only on the exact day),
        // so a mandate isn't silently missed when the app wasn't opened on that day.
        const dueDay = (m: Mandate) => clampDayToMonth(today.getFullYear(), today.getMonth(), m.dayOfMonth);
        const mandatesToRun = state.mandates.filter(m =>
            m.isEnabled &&
            currentDay >= dueDay(m) &&
            m.lastRunDate?.substring(0, 7) !== currentMonthYear &&
            m.lastSkippedDate?.substring(0, 7) !== currentMonthYear
        );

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

        // Create transaction
        const transaction: Transaction = {
            id: crypto.randomUUID(),
            accountId: mandate.sourceAccountId,
            toAccountId: mandate.destinationAccountId,
            amount: mandate.amount,
            type: 'transfer',
            category: 'Transfer',
            date: transactionDate ?? new Date().toISOString(),
            note: `Mandate: ${mandate.description}`,
        };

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
        const items = state[type] as any[];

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

        set({ [type]: updatedItems } as any);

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
        localStorage.setItem('finance-report-sort-by', sortBy);
        set({ reportSortBy: sortBy });
    },

    setShowEventsInReport: (show) => {
        localStorage.setItem('finance-show-events-in-report', String(show));
        set({ showEventsInReport: show });
    },

    setShowLogsInReport: (show) => {
        localStorage.setItem('finance-show-logs-in-report', String(show));
        set({ showLogsInReport: show });
    },

    setShowManualInReport: (show) => {
        localStorage.setItem('finance-show-manual-in-report', String(show));
        set({ showManualInReport: show });
    },

    setShowCategorySummaryInReport: (show) => {
        localStorage.setItem('finance-show-category-summary', String(show));
        set({ showCategorySummaryInReport: show });
    },

    setShowBudgetAndLimitsInReport: (show) => {
        localStorage.setItem('finance-show-budget-limits-in-report', String(show));
        set({ showBudgetAndLimitsInReport: show });
    },

    setPdfIncludeCharts: (show) => {
        localStorage.setItem('finance-pdf-include-charts', String(show));
        set({ pdfIncludeCharts: show });
    },

    setPdfIncludeAccountSummary: (show) => {
        localStorage.setItem('finance-pdf-include-account-summary', String(show));
        set({ pdfIncludeAccountSummary: show });
    },

    setPdfIncludeTransactions: (show) => {
        localStorage.setItem('finance-pdf-include-transactions', String(show));
        set({ pdfIncludeTransactions: show });
    },

    setPdfIncludeEventSummary: (show) => {
        localStorage.setItem('finance-pdf-include-event-summary', String(show));
        set({ pdfIncludeEventSummary: show });
    },

    setAllowIndividualEventExport: (allow) => {
        localStorage.setItem('finance-allow-individual-event-export', String(allow));
        set({ allowIndividualEventExport: allow });
    },

    setAccountOrderMode: (mode) => {
        localStorage.setItem('finance-account-order-mode', mode);
        set({ accountOrderMode: mode });
    },

    setAccountTypeOrder: (order) => {
        localStorage.setItem('finance-account-type-order', JSON.stringify(order));
        set({ accountTypeOrder: order });
    },

    reorderAccountTypes: (newOrder) => {
        localStorage.setItem('finance-account-type-order', JSON.stringify(newOrder));
        set({ accountTypeOrder: newOrder });
    },
}));
