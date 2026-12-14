export type AccountType = 'fixed-deposit' | 'savings' | 'credit' | 'cash' | 'stock' | 'mutual-fund' | 'other' | 'loan' | 'land' | 'insurance' | 'online-wallet';

export interface Holding {
    id: string;
    name: string;
    quantity: number;
    purchaseRate: number;
    purchasePrice: number; // calculated as quantity * purchaseRate
}

export interface LoanDetails {
    principalAmount: number;
    interestRate: number; // Annual interest rate in %
    monthlyEmi: number;
    emisLeft: number;
}

export interface InsuranceDetails {
    policyNumber: string;
    premiumAmount: number;
    renewalDate: string; // YYYY-MM-DD
}

export interface CreditCardDetails {
    statementDate: number; // Day of month (Billing Date)
    dueDate: number;       // Day of month
}

export interface AccountSection {
    id: string;
    name: string;
    amount: number;
}

export interface Account {
    id: string;
    name: string;
    type: AccountType;
    balance: number; // calculated from openingBalance + transactions (see lib/ledger.ts)
    openingBalance?: number;
    openingSections?: Record<string, number>; // by section id
    color: string;
    // Specific fields
    currentAmount?: number;
    accountNumber?: string;
    customerId?: string;
    dmatId?: string;
    holdings?: Holding[];
    loanDetails?: LoanDetails;
    insuranceDetails?: InsuranceDetails;
    creditCardDetails?: CreditCardDetails;
    subName?: string;
    isPrimary?: boolean;
    order?: number;
    includeInNetWorth?: boolean;
    includeInReports?: boolean;
    group?: 'banking' | 'investment';
    logsRequired?: boolean;
    sections?: AccountSection[];
}

export type TransactionType = 'income' | 'expense' | 'transfer';

export interface Transaction {
    id: string;
    accountId: string;
    toAccountId?: string; // For transfers
    amount: number;
    type: TransactionType;
    category: string;
    date: string;
    note?: string;
    eventId?: string; // For event-based tracking
    excludeFromBalance?: boolean;
    isBillPayment?: boolean; // Flag for credit card bill payments
    paidOutsideApp?: boolean; // Transfer whose money left from outside the app: only the destination's balance changes
    isAdjustment?: boolean; // Flag for credit card adjustment transactions (added to billed amount)
    isRefund?: boolean; // Income that gives back money for an earlier purchase; its category is an EXPENSE category
    sectionId?: string; // Optional subsection of the source account
    toSectionId?: string; // Optional subsection of the destination account (transfers)
    billImage?: string; // Older versions kept the photo here; it now lives in the bills table
    hasBill?: boolean;  // a photo is stored in the bills table under this transaction's id
}

/** A bill photo, stored apart from its transaction (same id) so lists don't load every image. */
export interface Bill {
    id: string;    // the transaction's id
    image: string; // data URL
}

export interface Category {
    id: string;
    name: string;
    type: TransactionType;
    icon: string;
    color: string;
    order?: number;
    limit?: number;
    ccLimit?: number;
    defaultNote?: string;
}

/**
 * What an event is for:
 * - 'tracker': a place or theme you tag spends to (e.g. a city) — shows the running total
 * - 'budget':  a trip or project with a budget — shows left / over budget
 * - 'summary': builds itself from rules (e.g. credit card bill payments) — one entry per month
 * Older events have no kind; it is inferred (budget if they have plan items, else tracker).
 */
export type EventKind = 'tracker' | 'budget' | 'summary';

export interface SummaryRule {
    source: 'card-payments' | 'categories';
    accountIds?: string[];     // card-payments: which cards (empty = all credit cards)
    categoryNames?: string[];  // categories: which expense categories
    previousMonth?: boolean;   // count each entry as the previous month's (pay on 1 Dec -> Nov)
}

export interface Event {
    id: string;
    name: string;
    description?: string;
    startDate: string;
    endDate?: string;
    color: string;
    icon: string;
    order?: number;
    includeInReports?: boolean;
    showLogs?: boolean;
    showTransactions?: boolean;
    showPlans?: boolean;
    kind?: EventKind;
    budget?: number;                  // budget events: overall budget (else the plan items' total)
    budgetBasis?: 'net' | 'gross';    // compare budget with spent minus money received back (net) or total spent
    summaryRule?: SummaryRule;        // summary events
}

export interface Mandate {
    id: string;
    sourceAccountId: string;      // the account money leaves (or, for income, arrives in)
    destinationAccountId: string; // transfers only; '' for recurring expenses and income
    kind?: 'transfer' | 'expense' | 'income'; // older mandates are transfers
    category?: string;            // recurring expenses and income
    amount: number;
    dayOfMonth: number; // 1-31
    description: string;
    isEnabled: boolean;
    lastRunDate?: string; // YYYY-MM-DD
    lastSkippedDate?: string; // YYYY-MM-DD
    order?: number;
}

export interface AuditTrail {
    id: string;
    timestamp: string;
    action: 'create' | 'update' | 'delete';
    entityType: 'transaction' | 'investment-log' | 'account';
    entityId: string;
    details: {
        // Snapshots of whatever changed (a transaction, account or log) as it was then; older entries vary in shape
        /* eslint-disable @typescript-eslint/no-explicit-any */
        previous?: any;
        current?: any;
        /* eslint-enable @typescript-eslint/no-explicit-any */
    };
    note?: string;
}

export interface InvestmentLog {
    id: string;
    accountId: string;
    date: string;
    type: 'value' | 'profit';
    amount: number;
    note?: string;
}
export interface EventLog {
    id: string;
    eventId?: string;
    amount: number;
    type: 'expense' | 'income';
    description: string;
    date: string;
}

export interface EventPlan {
    id: string;
    eventId: string;
    amount: number;
    description: string;
    date: string;
}
export type AccountOrderMode = 'custom' | 'name' | 'name-desc' | 'balance-desc' | 'balance-asc';

export interface FinanceSettings {
    isBalanceHidden?: boolean;
    isAccountsBalanceHidden?: boolean;
    hiddenAccountTypes?: string[];
    reportSortBy?: 'date' | 'amount';
    accountOrderMode?: AccountOrderMode;
    accountTypeOrder?: string[];
    showEventsInReport?: boolean;
    showLogsInReport?: boolean;
    showManualInReport?: boolean;
    showCategorySummaryInReport?: boolean;
    showBudgetAndLimitsInReport?: boolean;
    pdfIncludeCharts?: boolean;
    pdfIncludeAccountSummary?: boolean;
    pdfIncludeTransactions?: boolean;
    pdfIncludeEventSummary?: boolean;
    autoMonthlyReport?: boolean;
    autoBackupEnabled?: boolean;
    showInvestmentAccounts?: boolean;
    showAuditTrail?: boolean;
    passcode?: string;
    useBiometrics?: boolean;
    incomeIncludedAccountTypes?: string[];
    expenseIncludedAccountTypes?: string[];
}

