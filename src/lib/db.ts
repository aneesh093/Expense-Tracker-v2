import Dexie, { type Table } from 'dexie';
import dexieCloud from 'dexie-cloud-addon';
import { withOpening } from './ledger';
import type { CapturedMessage } from './capture';

/** Address of the sync database (not a secret). Set VITE_DEXIE_CLOUD_URL to "" to build without sync. */
export const CLOUD_URL: string = import.meta.env.VITE_DEXIE_CLOUD_URL ?? 'https://zb7e1snxo.dexie.cloud';

/** The app's own tables. Sync adds internal ones (login tokens etc.) that must never end up in a backup. */
export const DATA_TABLES = ['accounts', 'transactions', 'categories', 'events', 'mandates', 'auditTrails', 'investmentLogs', 'eventLogs', 'eventPlans', 'settings', 'bills', 'captured'];
import { type Account, type Transaction, type Category, type Event, type Mandate, type AuditTrail, type InvestmentLog, type EventLog, type EventPlan, type Bill } from '../types';

export class FinanceDatabase extends Dexie {
    accounts!: Table<Account, string>;
    transactions!: Table<Transaction, string>;
    categories!: Table<Category, string>;
    events!: Table<Event, string>;
    mandates!: Table<Mandate, string>;
    auditTrails!: Table<AuditTrail, string>;
    investmentLogs!: Table<InvestmentLog, string>;
    eventLogs!: Table<EventLog, string>;
    eventPlans!: Table<EventPlan, string>;
    bills!: Table<Bill, string>;
    settings!: Table<{ id: string; value: string }, string>;
    captured!: Table<CapturedMessage, string>;

    constructor() {
        super('FinanceDB', CLOUD_URL ? { addons: [dexieCloud] } : undefined);

        // Version 1: Initial schema
        this.version(1).stores({
            accounts: 'id, name, type, balance',
            transactions: 'id, date, accountId, toAccountId, type, category',
            categories: 'id, name, type'
        });

        // Version 2: Add events table and eventId index to transactions
        this.version(2).stores({
            accounts: 'id, name, type, balance',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate'
        });

        // Version 3: Add primary account flag and subname
        this.version(3).stores({
            accounts: 'id, name, type, balance, isPrimary',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate'
        });

        // Version 4: Add mandates
        this.version(4).stores({
            accounts: 'id, name, type, balance, isPrimary',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate',
            mandates: 'id, sourceAccountId, destinationAccountId, isEnabled'
        });

        // Version 5: Add audit trails
        this.version(5).stores({
            accounts: 'id, name, type, balance, isPrimary',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate',
            mandates: 'id, sourceAccountId, destinationAccountId, isEnabled',
            auditTrails: 'id, timestamp, action, entityType, entityId'
        });

        // Version 6: Add Investment Logs
        this.version(6).stores({
            accounts: 'id, name, type, balance, isPrimary',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate',
            mandates: 'id, sourceAccountId, destinationAccountId, isEnabled',
            auditTrails: 'id, timestamp, action, entityType, entityId',
            investmentLogs: 'id, accountId, date'
        });

        // Version 7: Add Event Logs
        this.version(7).stores({
            accounts: 'id, name, type, balance, isPrimary',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate',
            mandates: 'id, sourceAccountId, destinationAccountId, isEnabled',
            auditTrails: 'id, timestamp, action, entityType, entityId',
            investmentLogs: 'id, accountId, date',
            eventLogs: 'id, eventId, date'
        });

        // Version 8: Add Event Plans
        this.version(8).stores({
            accounts: 'id, name, type, balance, isPrimary',
            transactions: 'id, date, accountId, toAccountId, type, category, eventId',
            categories: 'id, name, type',
            events: 'id, name, startDate, endDate',
            mandates: 'id, sourceAccountId, destinationAccountId, isEnabled',
            auditTrails: 'id, timestamp, action, entityType, entityId',
            investmentLogs: 'id, accountId, date',
            eventLogs: 'id, eventId, date',
            eventPlans: 'id, eventId, date'
        });

        // Version 9: shared settings (other tables are unchanged and carried over)
        this.version(9).stores({ settings: 'id' });

        // Version 10: same tables; lets the sync add-on create its own
        this.version(10).stores({});

        // Version 11: bill photos in their own table (keyed by transaction id)
        this.version(11).stores({ bills: 'id' });

        // Version 12: payments read from messages, waiting to be reviewed
        this.version(12).stores({ captured: 'id, status, receivedAt' });

        if (CLOUD_URL) {
            this.cloud.configure({
                databaseUrl: CLOUD_URL,
                requireAuth: false,   // works without an account; syncs only after signing in
                nameSuffix: false,    // keep using the existing local database, not a new empty one
            });
        }
    }
}

export const db = new FinanceDatabase();

/**
 * Move bill photos out of transactions into the bills table. Runs at start-up and after a restore,
 * as ordinary changes, so with sync on the move also reaches the cloud and other devices.
 */
export async function moveBillImagesOut() {
    await db.transaction('rw', db.transactions, db.bills, async () => {
        const withImages = await db.transactions.filter((t) => !!t.billImage).toArray();
        if (!withImages.length) return;
        await db.bills.bulkPut(withImages.map((t) => ({ id: t.id, image: t.billImage! })));
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        await db.transactions.bulkPut(withImages.map(({ billImage, ...t }) => ({ ...t, hasBill: true })));
    });
}

/** Give accounts saved by older versions an opening balance, keeping the balance they show today. */
export async function convertLegacyAccounts() {
    await db.transaction('rw', db.accounts, db.transactions, async () => {
        const legacy = (await db.accounts.toArray()).filter((a) => a.openingBalance === undefined);
        if (!legacy.length) return;
        const transactions = await db.transactions.toArray();
        await db.accounts.bulkPut(legacy.map((a) => withOpening(a, transactions)));
    });
}

// Migration helper: Import data from localStorage
export async function migrateFromLocalStorage() {
    try {
        const localStorageKey = 'finance-storage';
        const existingData = localStorage.getItem(localStorageKey);

        if (!existingData) {
            console.log('No localStorage data to migrate');
            return false;
        }

        const data = JSON.parse(existingData);
        const state = data.state;

        if (!state) {
            console.log('No state data found in localStorage');
            return false;
        }

        // Check if already migrated
        const migrationFlag = localStorage.getItem('indexeddb-migrated');
        if (migrationFlag === 'true') {
            console.log('Data already migrated to IndexedDB');
            return false;
        }

        console.log('Starting migration from localStorage to IndexedDB...');

        // Migrate accounts
        if (state.accounts && state.accounts.length > 0) {
            await db.accounts.bulkPut(state.accounts);
            console.log(`Migrated ${state.accounts.length} accounts`);
        }

        // Migrate transactions
        if (state.transactions && state.transactions.length > 0) {
            await db.transactions.bulkPut(state.transactions);
            console.log(`Migrated ${state.transactions.length} transactions`);
        }

        // Migrate categories
        if (state.incomeCategories && state.incomeCategories.length > 0) {
            await db.categories.bulkPut(state.incomeCategories);
            console.log(`Migrated ${state.incomeCategories.length} income categories`);
        }

        if (state.expenseCategories && state.expenseCategories.length > 0) {
            await db.categories.bulkPut(state.expenseCategories);
            console.log(`Migrated ${state.expenseCategories.length} expense categories`);
        }

        // Set migration flag
        localStorage.setItem('indexeddb-migrated', 'true');
        console.log('Migration completed successfully!');

        return true;
    } catch (error) {
        console.error('Error during migration:', error);
        return false;
    }
}

// Helper functions for common operations
export const dbHelpers = {
    // Accounts
    async getAllAccounts(): Promise<Account[]> {
        return await db.accounts.toArray();
    },

    async getAccountById(id: string): Promise<Account | undefined> {
        return await db.accounts.get(id);
    },

    async addAccount(account: Account): Promise<string> {
        return await db.accounts.add(account);
    },

    async updateAccount(id: string, updates: Partial<Account>): Promise<number> {
        return await db.accounts.update(id, updates);
    },

    async deleteAccount(id: string): Promise<void> {
        await db.accounts.delete(id);
    },

    // Transactions
    async getAllTransactions(): Promise<Transaction[]> {
        return await db.transactions.orderBy('date').reverse().toArray();
    },

    async getTransactionById(id: string): Promise<Transaction | undefined> {
        return await db.transactions.get(id);
    },

    async getTransactionsByAccount(accountId: string): Promise<Transaction[]> {
        return await db.transactions
            .where('accountId').equals(accountId)
            .or('toAccountId').equals(accountId)
            .reverse()
            .sortBy('date');
    },

    async addTransaction(transaction: Transaction): Promise<string> {
        return await db.transactions.add(transaction);
    },

    async updateTransaction(id: string, updates: Partial<Transaction>): Promise<number> {
        return await db.transactions.update(id, updates);
    },

    async deleteTransaction(id: string): Promise<void> {
        await db.transactions.delete(id);
    },

    // Categories
    async getAllCategories(): Promise<Category[]> {
        return await db.categories.toArray();
    },

    async getCategoriesByType(type: 'income' | 'expense'): Promise<Category[]> {
        return await db.categories.where('type').equals(type).toArray();
    },

    async addCategory(category: Category): Promise<string> {
        return await db.categories.add(category);
    },

    async updateCategory(id: string, updates: Partial<Category>): Promise<number> {
        return await db.categories.update(id, updates);
    },

    async deleteCategory(id: string): Promise<void> {
        await db.categories.delete(id);
    },

    // Events
    async getAllEvents(): Promise<Event[]> {
        return await db.events.orderBy('startDate').reverse().toArray();
    },

    async getEventById(id: string): Promise<Event | undefined> {
        return await db.events.get(id);
    },

    async addEvent(event: Event): Promise<string> {
        return await db.events.add(event);
    },

    async updateEvent(id: string, updates: Partial<Event>): Promise<number> {
        return await db.events.update(id, updates);
    },

    async deleteEvent(id: string): Promise<void> {
        await db.events.delete(id);
    },

    // Mandates
    async getAllMandates(): Promise<Mandate[]> {
        return await db.mandates.toArray();
    },

    async addMandate(mandate: Mandate): Promise<string> {
        return await db.mandates.add(mandate);
    },

    async updateMandate(id: string, updates: Partial<Mandate>): Promise<number> {
        return await db.mandates.update(id, updates);
    },

    async deleteMandate(id: string): Promise<void> {
        await db.mandates.delete(id);
    },

    // Audit Trails
    async getAllAuditTrails(): Promise<AuditTrail[]> {
        return await db.auditTrails.orderBy('timestamp').reverse().toArray();
    },

    async addAuditTrail(auditTrail: AuditTrail): Promise<string> {
        return await db.auditTrails.add(auditTrail);
    },

    // Investment Logs
    async getInvestmentLogs(): Promise<InvestmentLog[]> {
        return await db.investmentLogs.orderBy('date').reverse().toArray();
    },

    async addInvestmentLog(log: InvestmentLog): Promise<string> {
        return await db.investmentLogs.add(log);
    },

    async deleteInvestmentLog(id: string): Promise<void> {
        await db.investmentLogs.delete(id);
    },

    // Event Logs
    async getAllEventLogs(): Promise<EventLog[]> {
        return await db.eventLogs.orderBy('date').reverse().toArray();
    },

    async getEventLogsByEvent(eventId: string): Promise<EventLog[]> {
        return await db.eventLogs.where('eventId').equals(eventId).sortBy('date');
    },

    async addEventLog(log: EventLog): Promise<string> {
        return await db.eventLogs.add(log);
    },

    async updateEventLog(id: string, updates: Partial<EventLog>): Promise<number> {
        return await db.eventLogs.update(id, updates);
    },

    async deleteEventLog(id: string): Promise<void> {
        await db.eventLogs.delete(id);
    },

    // Event Plans
    async getAllEventPlans(): Promise<EventPlan[]> {
        return await db.eventPlans.orderBy('date').reverse().toArray();
    },

    async getEventPlansByEvent(eventId: string): Promise<EventPlan[]> {
        return await db.eventPlans.where('eventId').equals(eventId).sortBy('date');
    },

    async addEventPlan(plan: EventPlan): Promise<string> {
        return await db.eventPlans.add(plan);
    },

    async updateEventPlan(id: string, updates: Partial<EventPlan>): Promise<number> {
        return await db.eventPlans.update(id, updates);
    },

    async deleteEventPlan(id: string): Promise<void> {
        await db.eventPlans.delete(id);
    }
};
