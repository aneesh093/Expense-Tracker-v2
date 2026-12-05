import { describe, it, expect, beforeEach } from 'vitest';
import { db, moveBillImagesOut } from './db';
import { splitBill } from './bills';
import type { Transaction } from '../types';

const tx = (id: string, extra: Partial<Transaction> = {}): Transaction =>
    ({ id, accountId: 'a', amount: 10, type: 'expense', category: 'Food', date: '2026-12-01T06:30:00.000Z', ...extra });

beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
});

describe('splitBill', () => {
    it('keeps only a flag on the transaction', () => {
        expect(splitBill(tx('1', { billImage: 'data:x' }))).toEqual({
            transaction: { ...tx('1'), hasBill: true },
            bill: { id: '1', image: 'data:x' },
        });
        expect(splitBill(tx('2', { hasBill: true })).transaction.hasBill).toBeUndefined();
    });
});

describe('moveBillImagesOut', () => {
    it('moves photos from older transactions into the bills table, once', async () => {
        await db.transactions.bulkPut([tx('1', { billImage: 'data:photo1' }), tx('2'), tx('3', { billImage: 'data:photo3' })]);
        await moveBillImagesOut();
        const rows = await db.transactions.toArray();
        expect(rows.every((t) => t.billImage === undefined)).toBe(true);
        expect(rows.filter((t) => t.hasBill).map((t) => t.id).sort()).toEqual(['1', '3']);
        expect(await db.bills.get('3')).toEqual({ id: '3', image: 'data:photo3' });
        await moveBillImagesOut(); // nothing left to move; nothing changes
        expect(await db.bills.count()).toBe(2);
        expect((await db.transactions.get('2'))?.hasBill).toBeUndefined();
    });
});
