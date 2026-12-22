import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { addMonths, format, isSameMonth } from 'date-fns';
import { ArrowLeft, ChevronLeft, ChevronRight, Target } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { monthBudgets, categoryComparison, type BudgetLine } from '../lib/budgets';
import { MonthChangeBadge } from '../components/MonthChangeBadge';
import { cn, formatCurrency } from '../lib/utils';

const Bar = ({ value, max, tone }: { value: number; max: number; tone: BudgetLine['status'] }) => (
    <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div
            className={cn('h-full rounded-full', tone === 'over' ? 'bg-rose-500' : tone === 'near' ? 'bg-amber-500' : 'bg-emerald-500')}
            style={{ width: `${Math.min(100, max > 0 ? (value / max) * 100 : 0)}%` }}
        />
    </div>
);

/** Monthly spending per category against the limits set under Categories. */
export function Budgets() {
    const navigate = useNavigate();
    const { transactions, accounts, categories } = useFinanceStore(useShallow((s) => ({ transactions: s.transactions, accounts: s.accounts, categories: s.categories })));
    const [month, setMonth] = useState(() => new Date());
    const lines = useMemo(() => monthBudgets(transactions, accounts, categories, month), [transactions, accounts, categories, month]);
    const compared = useMemo(() => categoryComparison(transactions, accounts, categories, month), [transactions, accounts, categories, month]);
    const isCurrent = isSameMonth(month, new Date());
    const prevLabel = format(addMonths(month, -1), 'MMM');
    const over = lines.filter((l) => l.status === 'over').length;

    return (
        <div className="space-y-4 pb-24">
            <header className="flex items-center justify-between">
                <div className="flex items-center">
                    <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                        <ArrowLeft size={22} />
                    </button>
                    <h1 className="ml-1 text-2xl font-bold text-gray-900">Budgets</h1>
                </div>
                <button onClick={() => navigate('/categories')} className="text-xs font-semibold text-blue-600">Edit limits</button>
            </header>

            <div className="flex items-center justify-between bg-white rounded-2xl border border-gray-100 p-2">
                <button onClick={() => setMonth(addMonths(month, -1))} className="p-2 rounded-xl hover:bg-gray-50" aria-label="Previous month"><ChevronLeft size={18} /></button>
                <span className="text-sm font-bold text-gray-900">{format(month, 'MMMM yyyy')}</span>
                <button onClick={() => setMonth(addMonths(month, 1))} disabled={isCurrent} className="p-2 rounded-xl hover:bg-gray-50 disabled:opacity-30" aria-label="Next month"><ChevronRight size={18} /></button>
            </div>

            {lines.length === 0 ? (
                <div className="text-center py-12 px-6 bg-white rounded-2xl border border-dashed border-gray-200">
                    <Target size={36} className="mx-auto text-gray-300 mb-3" />
                    <p className="text-sm font-semibold text-gray-800 mb-1">No monthly limits yet</p>
                    <p className="text-xs text-gray-500 mb-4">Set a limit on a category, e.g. Food ₹8,000, to see how much is left each month.</p>
                    <button onClick={() => navigate('/categories')} className="bg-blue-600 text-white px-5 py-2 rounded-xl text-sm font-semibold">Set limits</button>
                </div>
            ) : (
                <>
                    <p className="text-xs text-gray-500 px-1">
                        {over ? `${over} over budget. ` : ''}Spending from everyday accounts, after refunds.{isCurrent ? '' : ' Past month.'}
                    </p>
                    <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                        {lines.map((l) => (
                            <div key={l.category.id} className="p-4 space-y-2">
                                <div className="flex justify-between items-baseline gap-2">
                                    <span className="text-sm font-bold text-gray-900 truncate">{l.category.name}</span>
                                    {l.limit !== undefined && (
                                        <span className={cn('text-xs font-bold tabular-nums shrink-0', l.spent > l.limit ? 'text-rose-600' : 'text-gray-600')}>
                                            {l.spent > l.limit ? `${formatCurrency(l.spent - l.limit)} over` : `${formatCurrency(l.limit - l.spent)} left`}
                                        </span>
                                    )}
                                </div>
                                {l.limit !== undefined && (
                                    <>
                                        <Bar value={l.spent} max={l.limit} tone={l.spent > l.limit ? 'over' : l.spent >= l.limit * 0.8 ? 'near' : 'ok'} />
                                        <p className="text-[11px] text-gray-500 tabular-nums">
                                            {formatCurrency(l.spent)} of {formatCurrency(l.limit)} · {prevLabel} {formatCurrency(l.lastMonthSpent)}
                                            <MonthChangeBadge thisMonth={l.spent} lastMonth={l.lastMonthSpent} className="ml-1.5" />
                                        </p>
                                    </>
                                )}
                                {l.cardLimit !== undefined && (
                                    <>
                                        <Bar value={l.cardSpent} max={l.cardLimit} tone={l.cardSpent > l.cardLimit ? 'over' : l.cardSpent >= l.cardLimit * 0.8 ? 'near' : 'ok'} />
                                        <p className="text-[11px] text-gray-500 tabular-nums">On credit cards: {formatCurrency(l.cardSpent)} of {formatCurrency(l.cardLimit)}</p>
                                    </>
                                )}
                            </div>
                        ))}
                    </div>
                </>
            )}

            {/* Every category, this month against the one before */}
            {compared.length > 0 && (
                <section aria-label="All categories">
                    <div className="flex items-baseline justify-between px-1 mb-2">
                        <h2 className="text-sm font-bold text-gray-900">All categories</h2>
                        <span className="text-[11px] text-gray-500">{format(month, 'MMM')} vs {prevLabel}</span>
                    </div>
                    <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                        {compared.map((c) => (
                            <div key={c.category.id} className="flex items-center justify-between gap-3 px-4 py-3">
                                <span className="text-sm font-semibold text-gray-900 truncate">{c.category.name}</span>
                                <span className="text-right shrink-0">
                                    <span className="block text-sm font-bold tabular-nums text-gray-900">{formatCurrency(c.thisMonth)}</span>
                                    <span className="block text-[11px] text-gray-500 tabular-nums">
                                        {prevLabel} {formatCurrency(c.lastMonth)}
                                        <MonthChangeBadge thisMonth={c.thisMonth} lastMonth={c.lastMonth} className="ml-1.5" />
                                    </span>
                                </span>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}
