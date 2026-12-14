import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { X } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { billPaymentTransaction, defaultPayFrom, payFromAccounts } from '../lib/billPayment';
import { getLocalYYYYMMDD } from '../lib/mandateDates';
import { cn, formatCurrency, generateId } from '../lib/utils';
import type { Account } from '../types';

/** Settle a card's billed amount in one step: amount, account paid from, date, or a manual payment. */
export function PayBillSheet({ card, billed, onClose }: { card: Account; billed: number; onClose: () => void }) {
    const { accounts, transactions, addTransaction, deleteTransaction, showNotice } = useFinanceStore(useShallow((s) => ({
        accounts: s.accounts, transactions: s.transactions, addTransaction: s.addTransaction,
        deleteTransaction: s.deleteTransaction, showNotice: s.showNotice,
    })));
    const choices = payFromAccounts(accounts);
    const today = getLocalYYYYMMDD(new Date());
    const [amount, setAmount] = useState(() => (Math.round(billed * 100) / 100).toString());
    const [fromId, setFromId] = useState(() => defaultPayFrom(card.id, accounts, transactions) ?? '');
    const [day, setDay] = useState(today);
    const [manual, setManual] = useState(false);

    const value = parseFloat(amount);
    const from = choices.find((a) => a.id === fromId);
    const short = !manual && from !== undefined && Number.isFinite(value) && value > from.balance + 0.005;
    const canSave = Number.isFinite(value) && value > 0 && !!from && !short;

    const save = () => {
        if (!from || !canSave) return;
        const id = generateId();
        const result = addTransaction(billPaymentTransaction({ id, card, fromAccountId: from.id, amount: value, day, manual }));
        if (!result.ok) { alert(result.error); return; }
        onClose();
        showNotice('info', `${card.name} bill marked as paid.`, {
            label: 'Undo',
            run: () => { const undone = deleteTransaction(id); if (!undone.ok) alert(undone.error); },
        });
    };

    // Rendered at the top of the page, so it never inherits the colours of where it's opened from
    return createPortal(
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="pay-bill-title" onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md bg-white rounded-3xl p-5 space-y-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 id="pay-bill-title" className="text-lg font-bold text-gray-900">Mark {card.name} bill as paid</h2>
                        <p className="text-xs text-gray-500">Billed {formatCurrency(billed)}</p>
                    </div>
                    <button onClick={onClose} className="p-1.5 -mr-1 text-gray-400 hover:bg-gray-100 rounded-full" aria-label="Close"><X size={20} /></button>
                </div>

                <label className="block">
                    <span className="block text-xs font-semibold text-gray-600 mb-1">Amount paid</span>
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
                        className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-lg font-bold tabular-nums focus:ring-2 focus:ring-blue-500 outline-none" />
                    {Number.isFinite(value) && value > 0 && Math.abs(value - billed) > 0.005 && (
                        <span className="block text-[11px] text-gray-500 mt-1">
                            {value < billed ? `${formatCurrency(billed - value)} will still be due.` : `${formatCurrency(value - billed)} more than billed goes towards unbilled spends.`}
                        </span>
                    )}
                </label>

                {choices.length === 0 ? (
                    <p className="text-sm text-rose-600">Add a bank, cash or wallet account first, to pay the bill from.</p>
                ) : (
                    <label className="block">
                        <span className="block text-xs font-semibold text-gray-600 mb-1">Paid from</span>
                        <select value={fromId} onChange={(e) => setFromId(e.target.value)}
                            className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none">
                            {choices.map((a) => <option key={a.id} value={a.id}>{a.name} · {formatCurrency(a.balance)}</option>)}
                        </select>
                        {short && <span className="block text-[11px] text-rose-600 mt-1">{from!.name} has only {formatCurrency(from!.balance)}. Lower the amount, pick another account, or mark it manual.</span>}
                    </label>
                )}

                <label className="block">
                    <span className="block text-xs font-semibold text-gray-600 mb-1">Paid on</span>
                    <input type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)}
                        className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 cursor-pointer">
                    <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} className="mt-0.5 w-4 h-4 accent-blue-600" />
                    <span>
                        <span className="block text-sm font-semibold text-gray-800">Manual payment</span>
                        <span className="block text-[11px] text-gray-500">
                            Clears the bill without changing {from ? from.name : 'the account'}'s balance. Use it if you paid from an account
                            that isn't in the app, or already recorded the money leaving.
                        </span>
                    </span>
                </label>

                <button onClick={save} disabled={!canSave}
                    className={cn('w-full py-3.5 rounded-2xl font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40')}>
                    Mark as paid{Number.isFinite(value) && value > 0 ? ` · ${formatCurrency(value)}` : ''}
                </button>
            </div>
        </div>,
        document.body
    );
}
