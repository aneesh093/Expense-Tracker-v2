import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft, Inbox, Settings2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useFinanceStore } from '../store/useFinanceStore';
import { capturedDate, findRecorded, suggestAccount, suggestCategory, type CapturedMessage } from '../lib/capture';
import { getLocalYYYYMMDD } from '../lib/mandateDates';
import { cn, formatCurrency } from '../lib/utils';

const SOURCE_LABEL: Record<CapturedMessage['source'], string> = {
    sms: 'Bank SMS', notification: 'App notification', email: 'Email', share: 'Shared', paste: 'Pasted',
};

type Draft = { accountId: string; category: string; note: string; day: string };

/** Payments read from messages. Nothing is recorded until it's added here. */
export function ReviewCaptured() {
    const navigate = useNavigate();
    const s = useFinanceStore(useShallow((st) => ({
        captured: st.captured, accounts: st.accounts, categories: st.categories, transactions: st.transactions,
        rules: st.captureRules, addCaptured: st.addCaptured, dismissCaptured: st.dismissCaptured, showNotice: st.showNotice,
    })));
    const [drafts, setDrafts] = useState<Record<string, Partial<Draft>>>({});
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    const rows = useMemo(() => s.captured.map((c) => {
        const at = capturedDate(c);
        const d = drafts[c.id] ?? {};
        const draft: Draft = {
            accountId: d.accountId ?? suggestAccount(c.parsed, s.accounts, s.rules) ?? '',
            category: d.category ?? suggestCategory(c.parsed, s.categories, s.rules) ?? '',
            note: d.note ?? c.parsed.party ?? '',
            day: d.day ?? getLocalYYYYMMDD(new Date(at)),
        };
        const recorded = findRecorded(c.parsed, at, s.transactions, draft.accountId || undefined);
        const ready = !!draft.accountId && !!draft.category && !recorded && !c.parsed.cardBillPayment;
        return { c, at, draft, recorded, ready };
    }), [s.captured, s.accounts, s.categories, s.transactions, s.rules, drafts]);

    const change = (id: string, patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
    const dateFor = (at: string, day: string) => (getLocalYYYYMMDD(new Date(at)) === day ? at : new Date(`${day}T12:00:00`).toISOString());

    const add = async (row: (typeof rows)[number]) => {
        const result = await s.addCaptured(row.c.id, { ...row.draft, date: dateFor(row.at, row.draft.day) });
        setErrors((e) => ({ ...e, [row.c.id]: result.ok ? '' : result.error }));
        return result.ok;
    };
    const addAll = async () => {
        setBusy(true);
        let done = 0;
        for (const row of rows.filter((r) => r.ready)) if (await add(row)) done++;
        setBusy(false);
        s.showNotice('info', `${done} payment${done === 1 ? '' : 's'} added.`);
    };
    const ready = rows.filter((r) => r.ready).length;

    return (
        <div className="space-y-4 pb-28">
            <header className="flex items-center gap-2">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back"><ArrowLeft size={22} /></button>
                <h1 className="text-2xl font-bold text-gray-900 flex-1">To review</h1>
                <button onClick={() => navigate('/settings/capture')} className="p-2 text-gray-500 hover:bg-gray-100 rounded-full" aria-label="Set up auto-add"><Settings2 size={20} /></button>
            </header>

            {rows.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center space-y-3">
                    <Inbox size={36} className="mx-auto text-gray-300" />
                    <p className="text-sm text-gray-600">Nothing to review. Payments read from your bank SMS and UPI apps will wait here.</p>
                    <button onClick={() => navigate('/settings/capture')} className="text-sm font-semibold text-blue-600">Set up auto-add</button>
                </div>
            ) : rows.map((row) => {
                const { c, draft, recorded } = row;
                const p = c.parsed;
                const kindCategories = s.categories.filter((cat) => cat.type === p.kind);
                return (
                    <article key={c.id} className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3" aria-label={`${formatCurrency(p.amount)} ${p.party ?? ''}`}>
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-900 truncate">{p.party ?? (p.kind === 'expense' ? 'Payment' : 'Money received')}</p>
                                <p className="text-[11px] text-gray-500">
                                    {format(parseISO(row.at), 'd MMM, h:mm a')} · {SOURCE_LABEL[c.source]}{p.bank ? ` · ${p.bank}` : ''}{p.digits ? ` ••${p.digits}` : ''}
                                </p>
                            </div>
                            <p className={cn('text-lg font-bold tabular-nums shrink-0', p.kind === 'expense' ? 'text-gray-900' : 'text-emerald-600')}>
                                {p.kind === 'expense' ? '−' : '+'}{formatCurrency(p.amount)}
                            </p>
                        </div>

                        {p.cardBillPayment && (
                            <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2">This is a payment towards a card bill, not income. Skip it and use “Mark bill as paid” on the card instead.</p>
                        )}
                        {recorded && (
                            <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2">
                                Looks already recorded: {formatCurrency(recorded.amount)} {recorded.note ? `“${recorded.note}” ` : ''}{recorded.category} on {format(parseISO(recorded.date), 'd MMM')}. Skip it unless it's a second payment.
                            </p>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                            <label className="text-[11px] font-semibold text-gray-500">{p.kind === 'expense' ? 'Paid from' : 'Received in'}
                                <select value={draft.accountId} onChange={(e) => change(c.id, { accountId: e.target.value })}
                                    className={cn('mt-1 w-full p-2 bg-gray-50 border rounded-lg text-sm text-gray-900', draft.accountId ? 'border-gray-200' : 'border-amber-400')}>
                                    <option value="">Choose account</option>
                                    {s.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                </select>
                            </label>
                            <label className="text-[11px] font-semibold text-gray-500">Category
                                <select value={draft.category} onChange={(e) => change(c.id, { category: e.target.value })}
                                    className="mt-1 w-full p-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-900">
                                    <option value="">Choose</option>
                                    {kindCategories.map((cat) => <option key={cat.id} value={cat.name}>{cat.name}</option>)}
                                </select>
                            </label>
                            <label className="text-[11px] font-semibold text-gray-500">Note
                                <input value={draft.note} onChange={(e) => change(c.id, { note: e.target.value })}
                                    className="mt-1 w-full p-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-900" />
                            </label>
                            <label className="text-[11px] font-semibold text-gray-500">Date
                                <input type="date" value={draft.day} max={getLocalYYYYMMDD(new Date())} onChange={(e) => e.target.value && change(c.id, { day: e.target.value })}
                                    className="mt-1 w-full p-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-900" />
                            </label>
                        </div>

                        {errors[c.id] && <p className="text-xs text-rose-600">{errors[c.id]}</p>}

                        <div className="flex items-center gap-2">
                            <button onClick={() => void add(row)} disabled={!draft.accountId || !draft.category || busy}
                                className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-40">Add</button>
                            <button onClick={() => void s.dismissCaptured(c.id)} disabled={busy}
                                className="flex-1 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-semibold">Skip</button>
                        </div>
                        <details className="text-[11px] text-gray-500">
                            <summary className="cursor-pointer">Original message</summary>
                            <p className="mt-1 whitespace-pre-wrap break-words">{c.text}</p>
                        </details>
                    </article>
                );
            })}

            {ready > 1 && (
                <div className="fixed bottom-20 md:bottom-6 left-0 right-0 md:left-64 px-4 z-30">
                    <button onClick={() => void addAll()} disabled={busy}
                        className="w-full max-w-3xl mx-auto block py-3.5 rounded-2xl bg-blue-600 text-white font-bold shadow-lg disabled:opacity-50">
                        Add all {ready} ready
                    </button>
                </div>
            )}
        </div>
    );
}
