import type { Bill, Transaction } from '../types';

/**
 * Separate a transaction from its bill photo: the transaction is stored with only a hasBill flag,
 * the photo goes to the bills table under the same id.
 */
export function splitBill(t: Transaction): { transaction: Transaction; bill?: Bill } {
    const { billImage, ...rest } = t;
    if (billImage) return { transaction: { ...rest, hasBill: true }, bill: { id: t.id, image: billImage } };
    return { transaction: { ...rest, hasBill: undefined } };
}

/** Does this transaction have a bill photo (stored separately, or still inside it from an older version)? */
export const hasBillPhoto = (t: Transaction) => !!(t.hasBill || t.billImage);
