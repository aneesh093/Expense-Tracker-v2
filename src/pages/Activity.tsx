import { useMemo, useState } from 'react';
import { hasBillPhoto } from '../lib/bills';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { format } from 'date-fns';
import { ArrowLeft, Search, X, ArrowDownRight, ArrowUpRight, ArrowRightLeft, Undo2, Paperclip } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { filterActivity, DEFAULT_ACTIVITY_FILTER, type ActivityFilter } from '../lib/activity';
import { cn, formatCurrency } from '../lib/utils';

const STORAGE_KEY = 'activity-filters';
const PAGE = 150;

const loadFilter = (): ActivityFilter => {
    try {
        return { ...DEFAULT_ACTIVITY_FILTER, ...JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') };
    } catch {
        return DEFAULT_ACTIVITY_FILTER;
    }
};

const Select = ({ value, onChange, label, children }: { value: string; onChange: (v: string) => void; label: string; children: React.ReactNode }) => (
    <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn('shrink-0 text-xs font-semibold rounded-full border px-3 py-1.5 bg-white appearance-none',
            value === 'all' || value === DEFAULT_ACTIVITY_FILTER.period ? 'border-gray-200 text-gray-700' : 'border-blue-300 text-blue-700 bg-blue-50')}
    >
        {children}
    </select>
);

/** Every transaction in one list, with search and filters, grouped by day. */
export function Activity() {
    const navigate = useNavigate();
    const { transactions, accounts, events, categories } = useFinanceStore(useShallow((s) => ({
        transactions: s.transactions, accounts: s.accounts, events: s.events, categories: s.categories,
    })));
    const [filter, setFilterState] = useState<ActivityFilter>(loadFilter);
    const [shown, setShown] = useState(PAGE);
    const setFilter = (patch: Partial<ActivityFilter>) => {
        const next = { ...filter, ...patch };
        setFilterState(next);
        setShown(PAGE);
        try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    };

    const results = useMemo(() => filterActivity(transactions, accounts, events, filter), [transactions, accounts, events, filter]);
    const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
    const categoryNames = useMemo(() => [...new Set(categories.map((c) => c.name))].sort((a, b) => a.localeCompare(b)), [categories]);

    // Group the visible rows by day, with that day's spending (expenses minus refunds)
    const groups = useMemo(() => {
        const out: { day: string; label: string; spent: number; items: typeof results }[] = [];
        for (const t of results.slice(0, shown)) {
            const day = format(new Date(t.date), 'yyyy-MM-dd');
            let group = out[out.length - 1];
            if (!group || group.day !== day) {
                group = { day, label: format(new Date(t.date), 'EEE, d MMM yyyy'), spent: 0, items: [] };
                out.push(group);
            }
            group.items.push(t);
            if (!t.excludeFromBalance) group.spent += t.type === 'expense' ? t.amount : t.isRefund && t.type === 'income' ? -t.amount : 0;
        }
        return out;
    }, [results, shown]);

    const totals = useMemo(() => results.reduce((acc, t) => {
        if (t.excludeFromBalance) return acc;
        if (t.type === 'expense') acc.out += t.amount;
        else if (t.type === 'income') { if (t.isRefund) acc.out -= t.amount; else acc.in += t.amount; }
        return acc;
    }, { in: 0, out: 0 }), [results]);

    const filtersActive = JSON.stringify({ ...filter, search: '' }) !== JSON.stringify({ ...DEFAULT_ACTIVITY_FILTER, search: '' });

    return (
        <div className="space-y-4 pb-24">
            <header className="flex items-center">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                    <ArrowLeft size={22} />
                </button>
                <h1 className="ml-1 text-2xl font-bold text-gray-900">Activity</h1>
            </header>

            <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                    type="search"
                    value={filter.search}
                    onChange={(e) => setFilter({ search: e.target.value })}
                    placeholder="Search note, category, account, amount…"
                    aria-label="Search transactions"
                    className="w-full pl-10 pr-10 py-3 bg-white border border-gray-200 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
                {filter.search && (
                    <button onClick={() => setFilter({ search: '' })} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400" aria-label="Clear search">
                        <X size={16} />
                    </button>
                )}
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                <Select label="Period" value={filter.period} onChange={(v) => setFilter({ period: v as ActivityFilter['period'] })}>
                    <option value="this-month">This month</option>
                    <option value="last-month">Last month</option>
                    <option value="last-90">Last 90 days</option>
                    <option value="all">All time</option>
                </Select>
                <Select label="Type" value={filter.type} onChange={(v) => setFilter({ type: v as ActivityFilter['type'] })}>
                    <option value="all">All types</option>
                    <option value="expense">Expenses</option>
                    <option value="income">Income</option>
                    <option value="refund">Refunds</option>
                    <option value="transfer">Transfers</option>
                </Select>
                <Select label="Account" value={filter.accountId} onChange={(v) => setFilter({ accountId: v })}>
                    <option value="all">All accounts</option>
                    {[...accounts].sort((a, b) => a.name.localeCompare(b.name)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
                <Select label="Category" value={filter.category} onChange={(v) => setFilter({ category: v })}>
                    <option value="all">All categories</option>
                    {categoryNames.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
                {filtersActive && (
                    <button onClick={() => setFilter({ ...DEFAULT_ACTIVITY_FILTER, search: filter.search })} className="shrink-0 text-xs font-semibold text-blue-600 px-2">
                        Reset
                    </button>
                )}
            </div>

            <div className="flex justify-between text-xs text-gray-600 bg-white rounded-2xl border border-gray-100 px-4 py-3">
                <span>{results.length} transaction{results.length === 1 ? '' : 's'}</span>
                <span className="tabular-nums">Spent <strong className="text-gray-900">{formatCurrency(Math.max(0, totals.out))}</strong> · In <strong className="text-emerald-700">{formatCurrency(totals.in)}</strong></span>
            </div>

            {groups.length === 0 ? (
                <p className="text-center text-sm text-gray-500 py-14 bg-white rounded-2xl border border-dashed border-gray-200">
                    No transactions match.{filtersActive || filter.search ? ' Try another period or clear the search.' : ''}
                </p>
            ) : (
                groups.map((g) => (
                    <section key={g.day}>
                        <div className="flex justify-between items-baseline px-1 mb-1.5">
                            <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wide">{g.label}</h2>
                            {g.spent > 0 && <span className="text-xs text-gray-500 tabular-nums">Spent {formatCurrency(g.spent)}</span>}
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                            {g.items.map((t) => {
                                const refund = t.type === 'income' && t.isRefund;
                                const Icon = t.type === 'transfer' ? ArrowRightLeft : refund ? Undo2 : t.type === 'expense' ? ArrowDownRight : ArrowUpRight;
                                return (
                                    <button key={t.id} onClick={() => navigate(`/edit/${t.id}`)} className="w-full flex items-center gap-3 p-3.5 text-left hover:bg-gray-50">
                                        <span className={cn('p-2 rounded-full shrink-0',
                                            t.type === 'expense' ? 'bg-rose-50 text-rose-500' : t.type === 'transfer' ? 'bg-blue-50 text-blue-500' : 'bg-emerald-50 text-emerald-600')}>
                                            <Icon size={16} />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                                                <span className="truncate">{t.note || t.category}</span>
                                                {hasBillPhoto(t) && <Paperclip size={12} className="text-blue-500 shrink-0" />}
                                                {refund && <span className="text-[9px] font-bold uppercase text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded shrink-0">Refund</span>}
                                                {(t.excludeFromBalance || t.paidOutsideApp) && <span className="text-[9px] font-bold uppercase text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded shrink-0">Manual</span>}
                                            </span>
                                            <span className="block text-[11px] text-gray-500 truncate">
                                                {format(new Date(t.date), 'h:mm a')} · {accountName.get(t.accountId) ?? 'Deleted account'}
                                                {t.type === 'transfer' ? ` → ${t.toAccountId ? accountName.get(t.toAccountId) ?? 'Deleted account' : ''}` : t.note ? ` · ${t.category}` : ''}
                                            </span>
                                        </span>
                                        <span className={cn('text-sm font-bold tabular-nums shrink-0',
                                            t.type === 'expense' ? 'text-gray-900' : t.type === 'transfer' ? 'text-blue-700' : 'text-emerald-600')}>
                                            {t.type === 'expense' ? '−' : t.type === 'income' ? '+' : ''}{formatCurrency(t.amount)}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                ))
            )}

            {results.length > shown && (
                <button onClick={() => setShown(shown + PAGE)} className="w-full py-3 text-sm font-semibold text-blue-600 bg-white rounded-2xl border border-gray-100">
                    Show more ({results.length - shown} left)
                </button>
            )}
        </div>
    );
}
