import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { endOfDay, format, parseISO } from 'date-fns';
import { ArrowLeft, TrendingUp, TrendingDown } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import { useFinanceStore } from '../store/useFinanceStore';
import { canBeValued, investedAt, valueAccounts, valueHistory, STALE_DAYS, type Valuation } from '../lib/valuation';
import { getLocalYYYYMMDD } from '../lib/mandateDates';
import { cn, formatCurrency } from '../lib/utils';

const Gain = ({ gain, pct, className }: { gain: number; pct?: number; className?: string }) => (
    <span className={cn('inline-flex items-center gap-1 tabular-nums', gain >= 0 ? 'text-emerald-600' : 'text-rose-600', className)}>
        {gain >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
        {gain >= 0 ? '+' : '−'}{formatCurrency(Math.abs(gain))}{pct !== undefined && ` (${gain >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%)`}
    </span>
);

const lastUpdate = (v: Valuation) => {
    if (v.source === 'legacy') return 'Value entered earlier, date unknown';
    if (!v.asOf) return 'Never updated';
    const when = v.daysOld === 0 ? 'today' : v.daysOld === 1 ? 'yesterday' : `${v.daysOld} days ago`;
    return `Updated ${format(parseISO(v.asOf), 'd MMM')} (${when})`;
};

/** Record what each investment is worth now: one box per account, saved together. */
export function InvestmentValues() {
    const navigate = useNavigate();
    const { accounts, transactions, investmentLogs, recordInvestmentValues, showNotice } = useFinanceStore(useShallow((s) => ({
        accounts: s.accounts, transactions: s.transactions, investmentLogs: s.investmentLogs,
        recordInvestmentValues: s.recordInvestmentValues, showNotice: s.showNotice,
    })));
    const [date, setDate] = useState(() => getLocalYYYYMMDD(new Date()));
    const [entries, setEntries] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);

    const list = useMemo(() => accounts.filter((a) => canBeValued(a) && a.includeInNetWorth !== false)
        .sort((a, b) => a.name.localeCompare(b.name)), [accounts]);
    const valuations = useMemo(() => valueAccounts(list, transactions, investmentLogs), [list, transactions, investmentLogs]);
    const history = useMemo(() => valueHistory(list, transactions, investmentLogs, 12), [list, transactions, investmentLogs]);
    const hasHistory = investmentLogs.some((l) => list.some((a) => a.id === l.accountId));

    const totals = useMemo(() => {
        let invested = 0, value = 0;
        for (const v of valuations.values()) { invested += v.invested; value += v.value; }
        return { invested, value, gain: value - invested };
    }, [valuations]);

    const asOfDate = endOfDay(parseISO(date));
    const filled = list
        .map((a) => ({ account: a, value: parseFloat(entries[a.id] ?? '') }))
        .filter((e) => Number.isFinite(e.value) && e.value >= 0);

    const save = async () => {
        setSaving(true);
        const result = await recordInvestmentValues(filled.map((e) => ({ accountId: e.account.id, value: e.value })), date);
        setSaving(false);
        if (!result.ok) { alert(result.error); return; }
        setEntries({});
        showNotice('info', `Saved ${filled.length} value${filled.length === 1 ? '' : 's'}.`);
    };

    return (
        <div className="space-y-5 pb-28">
            <header className="flex items-center">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                    <ArrowLeft size={22} />
                </button>
                <h1 className="ml-1 text-2xl font-bold text-gray-900">Investment values</h1>
            </header>

            {list.length === 0 ? (
                <p className="text-center text-sm text-gray-500 py-14 bg-white rounded-2xl border border-dashed border-gray-200">
                    No investment accounts yet. Add a stock or mutual fund account to track its value.
                </p>
            ) : (
                <>
                    <section className="bg-white rounded-2xl border border-gray-100 p-4">
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <div>
                                <p className="text-[11px] text-gray-500">Invested</p>
                                <p className="text-sm font-bold text-gray-900 tabular-nums">{formatCurrency(totals.invested)}</p>
                            </div>
                            <div>
                                <p className="text-[11px] text-gray-500">Worth now</p>
                                <p className="text-sm font-bold text-gray-900 tabular-nums">{formatCurrency(totals.value)}</p>
                            </div>
                            <div>
                                <p className="text-[11px] text-gray-500">Gain</p>
                                <Gain gain={totals.gain} pct={totals.invested > 0 ? (totals.gain / totals.invested) * 100 : undefined} className="text-sm font-bold justify-center" />
                            </div>
                        </div>
                        {hasHistory && (
                            <div className="h-48 mt-4 -ml-2" aria-label="Invested and value over the last 12 months">
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={history}>
                                        <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                                        <YAxis tick={{ fontSize: 10 }} width={48} tickFormatter={(v: number) => v >= 100000 ? `${(v / 100000).toFixed(1)}L` : `${Math.round(v / 1000)}k`} />
                                        <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                                        <Legend wrapperStyle={{ fontSize: 11 }} />
                                        <Line type="monotone" dataKey="invested" name="Invested" stroke="#94a3b8" strokeWidth={2} dot={false} />
                                        <Line type="monotone" dataKey="value" name="Worth" stroke="#2563eb" strokeWidth={2} dot={false} />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </section>

                    <section>
                        <div className="flex items-end justify-between mb-2 px-1">
                            <div>
                                <h2 className="text-sm font-bold text-gray-900">Update values</h2>
                                <p className="text-[11px] text-gray-500">Enter what each is worth (from your broker or fund app). Leave blank to skip.</p>
                            </div>
                            <label className="text-[11px] text-gray-500 shrink-0">
                                Value on
                                <input type="date" value={date} max={getLocalYYYYMMDD(new Date())} onChange={(e) => e.target.value && setDate(e.target.value)}
                                    className="ml-1 text-xs bg-white border border-gray-200 rounded-lg px-2 py-1" aria-label="Date of these values" />
                            </label>
                        </div>
                        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                            {list.map((a) => {
                                const v = valuations.get(a.id)!;
                                const typed = parseFloat(entries[a.id] ?? '');
                                const investedThen = investedAt(a, transactions, asOfDate);
                                return (
                                    <div key={a.id} className="p-4 flex items-center gap-3">
                                        <div className="min-w-0 flex-1">
                                            <button onClick={() => navigate(`/accounts/${a.id}`)} className="text-sm font-semibold text-gray-900 truncate block text-left">{a.name}</button>
                                            <p className="text-[11px] text-gray-500 tabular-nums">
                                                Invested {formatCurrency(v.invested)} · Worth {formatCurrency(v.value)}
                                            </p>
                                            <p className={cn('text-[11px]', v.stale ? 'text-amber-600 font-medium' : 'text-gray-400')}>{lastUpdate(v)}</p>
                                            {Number.isFinite(typed) && <Gain gain={typed - investedThen} pct={investedThen > 0 ? ((typed - investedThen) / investedThen) * 100 : undefined} className="text-[11px] font-semibold" />}
                                        </div>
                                        <input
                                            type="number"
                                            inputMode="decimal"
                                            min="0"
                                            value={entries[a.id] ?? ''}
                                            onChange={(e) => setEntries({ ...entries, [a.id]: e.target.value })}
                                            placeholder={String(Math.round(v.value))}
                                            aria-label={`Value of ${a.name}`}
                                            className="w-32 text-right text-sm font-semibold p-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                                        />
                                    </div>
                                );
                            })}
                        </div>
                        <p className="mt-2 px-1 text-[11px] text-gray-500">
                            Gains count towards net worth, not income. Money you add later (a SIP, say) is added on top until the next update.
                            Values older than {STALE_DAYS} days are marked.
                        </p>
                    </section>

                    <div className="fixed bottom-20 lg:bottom-6 inset-x-0 lg:pl-60 px-4 z-20 pointer-events-none">
                        <div className="max-w-md lg:max-w-3xl mx-auto">
                            <button
                                onClick={save}
                                disabled={!filled.length || saving}
                                className="pointer-events-auto w-full py-3.5 rounded-2xl bg-blue-600 text-white font-bold shadow-lg disabled:opacity-40 disabled:shadow-none"
                            >
                                {filled.length ? `Save ${filled.length} value${filled.length === 1 ? '' : 's'}` : 'Enter a value to save'}
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
