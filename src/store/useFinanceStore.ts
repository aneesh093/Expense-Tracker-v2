import { create } from 'zustand';
import { type Account, type AccountType, type AccountOrderMode, type Transaction, type Category, type Event, type Mandate, type AuditTrail, type InvestmentLog, type EventLog, type EventPlan, type FinanceSettings } from '../types';
import { db, dbHelpers, migrateFromLocalStorage } from '../lib/db';

export const DEFAULT_ACCOUNT_TYPE_ORDER: AccountType[] = ['savings', 'credit', 'cash', 'fixed-deposit', 'online-wallet', 'loan', 'stock', 'mutual-fund', 'land', 'insurance', 'other'];

const getLocalYYYYMMDD = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

// Audit entries copy whole transactions; drop the (potentially large) base64 bill image
// so every edit doesn't duplicate megabytes of image data into the audit table.
const stripBillImage = (t: Transaction): Transaction => {
    if (!t.billImage) return t;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { billImage, ...rest } = t;
    return rest;
};

// Clamp a mandate's day to the last day of the given month (e.g. 31 -> 30 in April, 28/29 in Feb)
const clampDayToMonth = (year: number, month: number, day: number) =>
    Math.min(day, new Date(year, month + 1, 0).getDate());

const getNextMandateExecutionDateStr = (mandate: Mandate): string => {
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

type CreditCardStats = { unbilled: number; billed: number; totalDue: number };
const ccStatsCache = new WeakMap<Transaction[], { accounts: Account[]; results: Map<string, CreditCardStats> }>();

const computeCreditCardStats = (accounts: Account[], transactions: Transaction[], accountId: string, asOfDate?: Date): CreditCardStats => {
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

    addTransaction: (transaction: Transaction) => void;
    editTransaction: (id: string, updatedTransaction: Transaction) => void;
    deleteTransaction: (id: string) => void;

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
    runMandate: (id: string, runDate?: string, transactionDate?: string) => Promise<void>;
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
        set((state) => ({
            accounts: state.accounts.map((acc) => (acc.id === id ? { ...acc, ...updates } : acc)),
        }));
        dbHelpers.updateAccount(id, updates).catch(console.error);
    },

    deleteAccount: (id) => {
        const orphanMandates = get().mandates.filter((m) => m.sourceAccountId === id || m.destinationAccountId === id);
        set((state) => ({
            accounts: state.accounts.filter((acc) => acc.id !== id),
            transactions: state.transactions.filter((t) => t.accountId !== id && t.toAccountId !== id),
            // Mandates pointing at a deleted account would otherwise create transfers to nowhere
            mandates: state.mandates.filter((m) => m.sourceAccountId !== id && m.destinationAccountId !== id),
            investmentLogs: state.investmentLogs.filter((l) => l.accountId !== id),
        }));
        orphanMandates.forEach((m) => dbHelpers.deleteMandate(m.id).catch(console.error));
        db.investmentLogs.where('accountId').equals(id).delete().catch(console.error);
        dbHelpers.deleteAccount(id).catch(console.error);
        // Also delete related transactions
        db.transactions.where('accountId').equals(id).delete().catch(console.error);
        db.transactions.where('toAccountId').equals(id).delete().catch(console.error);
    },

    addTransaction: (transaction) => {
        // Prevent adding an expense that exceeds available balance on balance-tracking accounts
        if (transaction.type === 'expense' && !transaction.excludeFromBalance) {
            const sourceAccount = get().accounts.find((acc) => acc.id === transaction.accountId);
            if (sourceAccount && sourceAccount.type !== 'credit' && sourceAccount.type !== 'loan') {
                let available = sourceAccount.balance;
                if (transaction.sectionId && sourceAccount.sections) {
                    const sec = sourceAccount.sections.find((s) => s.id === transaction.sectionId);
                    if (sec) {
                        available = Math.min(available, sec.amount);
                    }
                }
                if (transaction.amount > available) {
                    console.error(`Cannot add expense: amount (${transaction.amount}) exceeds available balance (${available})`);
                    return;
                }
            }
        }

        set((state) => {
            const newTransactions = [...state.transactions, transaction];

            // If transaction is excluded from balance, don't update accounts
            if (transaction.excludeFromBalance) {
                return { transactions: newTransactions };
            }

            const updatedAccounts = state.accounts.map((acc) => {
                if (acc.id === transaction.accountId) {
                    // Logic for the SOURCE account
                    const isLoan = acc.type === 'loan';

                    const newBalance =
                        transaction.type === 'income'
                            ? acc.balance + transaction.amount // Income always increases balance (reduces debt for loan? No, income to loan is weird. Let's assume income adds to balance)
                            : transaction.type === 'expense'
                                ? acc.balance + (isLoan ? transaction.amount : -transaction.amount) // Expense: Loan increases (more debt), Savings decreases
                                : acc.balance + (isLoan ? transaction.amount : -transaction.amount); // Transfer Out: Same as expense
                                
                    let newSections = acc.sections;
                    if (transaction.sectionId && newSections) {
                        newSections = newSections.map(s => {
                            if (s.id === transaction.sectionId) {
                                const newAmount =
                                    transaction.type === 'income'
                                        ? s.amount + transaction.amount
                                        : transaction.type === 'expense'
                                            ? s.amount + (isLoan ? transaction.amount : -transaction.amount)
                                            : s.amount + (isLoan ? transaction.amount : -transaction.amount);
                                return { ...s, amount: newAmount };
                            }
                            return s;
                        });
                    }
                    
                    return { ...acc, balance: newBalance, sections: newSections };
                }
                if (transaction.type === 'transfer' && acc.id === transaction.toAccountId) {
                    // Logic for the DESTINATION account
                    const isLoan = acc.type === 'loan';
                    // Transfer IN: Savings increases, Loan decreases (Repayment)
                    return { ...acc, balance: acc.balance + (isLoan ? -transaction.amount : transaction.amount) };
                }
                return acc;
            });

            // Update account balances in IndexedDB
            updatedAccounts.forEach(acc => {
                if (acc.id === transaction.accountId || acc.id === transaction.toAccountId) {
                    dbHelpers.updateAccount(acc.id, { balance: acc.balance, sections: acc.sections }).catch(console.error);
                }
            });

            return { transactions: newTransactions, accounts: updatedAccounts };
        });

        // Audit Trail
        const auditTrail: AuditTrail = {
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            action: 'create',
            entityType: 'transaction',
            entityId: transaction.id,
            details: {
                current: stripBillImage(transaction)
            }
        };
        set((state) => ({ auditTrails: [auditTrail, ...state.auditTrails] }));
        dbHelpers.addAuditTrail(auditTrail).catch(console.error);

        dbHelpers.addTransaction(transaction).catch(console.error);
    },

    editTransaction: (id, updatedTransaction) => {
        const state = get();
        const oldTransaction = state.transactions.find((t) => t.id === id);
        if (!oldTransaction) return;

        // Revert old transaction effects if it was impacting balance
        let updatedAccounts = state.accounts;
        if (!oldTransaction.excludeFromBalance) {
            updatedAccounts = state.accounts.map((acc) => {
                if (acc.id === oldTransaction.accountId) {
                    const isLoan = acc.type === 'loan';
                    // Revert Source
                    const revertedBalance =
                        oldTransaction.type === 'income'
                            ? acc.balance - oldTransaction.amount
                            : oldTransaction.type === 'expense'
                                ? acc.balance - (isLoan ? oldTransaction.amount : -oldTransaction.amount)
                                : acc.balance - (isLoan ? oldTransaction.amount : -oldTransaction.amount);
                                
                    let revertedSections = acc.sections;
                    if (oldTransaction.sectionId && revertedSections) {
                        revertedSections = revertedSections.map(s => {
                            if (s.id === oldTransaction.sectionId) {
                                const revertedAmount =
                                    oldTransaction.type === 'income'
                                        ? s.amount - oldTransaction.amount
                                        : oldTransaction.type === 'expense'
                                            ? s.amount - (isLoan ? oldTransaction.amount : -oldTransaction.amount)
                                            : s.amount - (isLoan ? oldTransaction.amount : -oldTransaction.amount);
                                return { ...s, amount: revertedAmount };
                            }
                            return s;
                        });
                    }

                    return { ...acc, balance: revertedBalance, sections: revertedSections };
                }
                if (oldTransaction.type === 'transfer' && acc.id === oldTransaction.toAccountId) {
                    const isLoan = acc.type === 'loan';
                    // Revert Destination
                    return { ...acc, balance: acc.balance - (isLoan ? -oldTransaction.amount : oldTransaction.amount) };
                }
                return acc;
            });
        }

        // Apply new transaction effects if it's impacting balance
        if (!updatedTransaction.excludeFromBalance) {
            if (updatedTransaction.type === 'expense') {
                const sourceAcc = updatedAccounts.find((acc) => acc.id === updatedTransaction.accountId);
                if (sourceAcc && sourceAcc.type !== 'credit' && sourceAcc.type !== 'loan') {
                    let available = sourceAcc.balance;
                    if (updatedTransaction.sectionId && sourceAcc.sections) {
                        const sec = sourceAcc.sections.find((s) => s.id === updatedTransaction.sectionId);
                        if (sec) {
                            available = Math.min(available, sec.amount);
                        }
                    }
                    if (updatedTransaction.amount > available) {
                        console.error(`Cannot edit expense: amount (${updatedTransaction.amount}) exceeds available balance (${available})`);
                        return;
                    }
                }
            }

            updatedAccounts = updatedAccounts.map((acc) => {
                if (acc.id === updatedTransaction.accountId) {
                    const isLoan = acc.type === 'loan';
                    // Apply Source
                    const newBalance =
                        updatedTransaction.type === 'income'
                            ? acc.balance + updatedTransaction.amount
                            : updatedTransaction.type === 'expense'
                                ? acc.balance + (isLoan ? updatedTransaction.amount : -updatedTransaction.amount)
                                : acc.balance + (isLoan ? updatedTransaction.amount : -updatedTransaction.amount);
                                
                    let newSections = acc.sections;
                    if (updatedTransaction.sectionId && newSections) {
                        newSections = newSections.map(s => {
                            if (s.id === updatedTransaction.sectionId) {
                                const newAmount =
                                    updatedTransaction.type === 'income'
                                        ? s.amount + updatedTransaction.amount
                                        : updatedTransaction.type === 'expense'
                                            ? s.amount + (isLoan ? updatedTransaction.amount : -updatedTransaction.amount)
                                            : s.amount + (isLoan ? updatedTransaction.amount : -updatedTransaction.amount);
                                return { ...s, amount: newAmount };
                            }
                            return s;
                        });
                    }

                    return { ...acc, balance: newBalance, sections: newSections };
                }
                if (updatedTransaction.type === 'transfer' && acc.id === updatedTransaction.toAccountId) {
                    const isLoan = acc.type === 'loan';
                    // Apply Destination
                    return { ...acc, balance: acc.balance + (isLoan ? -updatedTransaction.amount : updatedTransaction.amount) };
                }
                return acc;
            });
        }

        set({
            transactions: state.transactions.map((t) => (t.id === id ? updatedTransaction : t)),
            accounts: updatedAccounts,
        });

        // Audit Trail
        const auditTrail: AuditTrail = {
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            action: 'update',
            entityType: 'transaction',
            entityId: id,
            details: {
                previous: stripBillImage(oldTransaction),
                current: stripBillImage(updatedTransaction)
            }
        };
        set((state) => ({ auditTrails: [auditTrail, ...state.auditTrails] }));
        dbHelpers.addAuditTrail(auditTrail).catch(console.error);

        // Update in IndexedDB
        dbHelpers.updateTransaction(id, updatedTransaction).catch(console.error);
        updatedAccounts.forEach(acc => {
            if (acc.id === updatedTransaction.accountId || acc.id === updatedTransaction.toAccountId ||
                acc.id === oldTransaction.accountId || acc.id === oldTransaction.toAccountId) {
                dbHelpers.updateAccount(acc.id, { balance: acc.balance, sections: acc.sections }).catch(console.error);
            }
        });
    },

    deleteTransaction: (id) => {
        const state = get();
        const transaction = state.transactions.find((t) => t.id === id);
        if (!transaction) return;

        const updatedAccounts = state.accounts.map((acc) => {
            // Only revert if transaction was impacting balance
            if (transaction.excludeFromBalance) return acc;

            if (acc.id === transaction.accountId) {
                const isLoan = acc.type === 'loan';
                // Revert Source (Same as Revert in edit)
                const newBalance =
                    transaction.type === 'income'
                        ? acc.balance - transaction.amount
                        : transaction.type === 'expense'
                            ? acc.balance - (isLoan ? transaction.amount : -transaction.amount) // Undo expense: Loan decreases, Savings increases
                            : acc.balance - (isLoan ? transaction.amount : -transaction.amount);
                            
                let newSections = acc.sections;
                if (transaction.sectionId && newSections) {
                    newSections = newSections.map(s => {
                        if (s.id === transaction.sectionId) {
                            const newAmount =
                                transaction.type === 'income'
                                    ? s.amount - transaction.amount
                                    : transaction.type === 'expense'
                                        ? s.amount - (isLoan ? transaction.amount : -transaction.amount)
                                        : s.amount - (isLoan ? transaction.amount : -transaction.amount);
                            return { ...s, amount: newAmount };
                        }
                        return s;
                    });
                }
                
                return { ...acc, balance: newBalance, sections: newSections };
            }
            if (transaction.type === 'transfer' && acc.id === transaction.toAccountId) {
                const isLoan = acc.type === 'loan';
                // Revert Destination (Same as Revert in edit)
                // Undo transfer in: Savings decreases, Loan increases (Debt returns)
                return { ...acc, balance: acc.balance - (isLoan ? -transaction.amount : transaction.amount) };
            }
            return acc;
        });

        set({
            transactions: state.transactions.filter((t) => t.id !== id),
            accounts: updatedAccounts,
        });

        // Audit Trail
        const auditTrail: AuditTrail = {
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            action: 'delete',
            entityType: 'transaction',
            entityId: id,
            details: {
                previous: stripBillImage(transaction)
            }
        };
        set((state) => ({ auditTrails: [auditTrail, ...state.auditTrails] }));
        dbHelpers.addAuditTrail(auditTrail).catch(console.error);

        // Update in IndexedDB
        dbHelpers.deleteTransaction(id).catch(console.error);
        updatedAccounts.forEach(acc => {
            if (acc.id === transaction.accountId || acc.id === transaction.toAccountId) {
                dbHelpers.updateAccount(acc.id, { balance: acc.balance, sections: acc.sections }).catch(console.error);
            }
        });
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
        set((state) => ({
            categories: state.categories.map((cat) =>
                cat.id === id ? { ...cat, ...updates } : cat
            )
        }));
        dbHelpers.updateCategory(id, updates).catch(console.error);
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
        const state = get();
        const transactionsToUpdate = state.transactions.filter(t => t.eventId === id);

        set((state) => ({
            events: state.events.filter((evt) => evt.id !== id),
            transactions: state.transactions.map((t) =>
                t.eventId === id ? { ...t, eventId: undefined } : t
            ),
        }));

        dbHelpers.deleteEvent(id).catch(console.error);
        transactionsToUpdate.forEach((t) => {
            dbHelpers.updateTransaction(t.id, { eventId: undefined }).catch(console.error);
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

        console.log(`Running ${mandatesToRun.length} mandates...`);

        for (const mandate of mandatesToRun) {
            const scheduled = new Date(today.getFullYear(), today.getMonth(), dueDay(mandate), 12);
            await get().runMandate(mandate.id, getLocalYYYYMMDD(scheduled), scheduled.toISOString());
        }
    },

    runMandate: async (id, runDate, transactionDate) => {
        const state = get();
        const mandate = state.mandates.find(m => m.id === id);
        if (!mandate) return;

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

        // Add transaction (this handles balances)
        get().addTransaction(transaction);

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
