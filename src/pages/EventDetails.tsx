import { useNavigate, useParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import {
    ArrowLeft, Edit2, Trash2, Plus, Calendar, Paperclip, Download, MapPin, ChevronDown, NotebookPen,
    ArrowDownRight, ArrowUpRight, Target,
} from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { computeEventTotals, computeSummary, describeSummaryRule, getEventKind, getEventStatus, type EventTotals } from '../lib/events';
import { cn, formatCurrency } from '../lib/utils';
import type { EventKind } from '../types';

const KIND_LABEL: Record<EventKind, string> = { budget: 'Trip / budget', tracker: 'Place / tracker', summary: 'Monthly summary' };

const Stat = ({ label, value, tone = 'default', sub }: { label: string; value: string; tone?: 'default' | 'good' | 'bad' | 'muted'; sub?: string }) => (
    <div className="bg-white border border-gray-100 shadow-sm rounded-2xl p-3 min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 truncate">{label}</p>
        <p className={cn('text-base font-extrabold tabular-nums truncate',
            tone === 'good' && 'text-emerald-600', tone === 'bad' && 'text-rose-600', tone === 'muted' && 'text-gray-500', tone === 'default' && 'text-gray-900')}>
            {value}
        </p>
        {sub && <p className="text-[10px] text-gray-500 truncate">{sub}</p>}
    </div>
);

const Tabs = <T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) => (
    <div className="flex p-1 bg-gray-100 rounded-xl">
        {options.map(([v, label]) => (
            <button key={v} onClick={() => onChange(v)} className={cn('flex-1 py-2 text-xs font-bold rounded-lg transition-all', value === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500')}>
                {label}
            </button>
        ))}
    </div>
);

/** A simple horizontal bar list (months or categories). */
const BarList = ({ rows, empty }: { rows: { key: string; label: string; amount: number; extra?: string }[]; empty: string }) => {
    const max = Math.max(1, ...rows.map((r) => r.amount));
    if (rows.length === 0) return <p className="text-center text-sm text-gray-400 py-10 bg-white rounded-2xl border border-dashed border-gray-200">{empty}</p>;
    return (
        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
            {rows.map((r) => (
                <div key={r.key} className="p-3.5">
                    <div className="flex justify-between text-sm mb-1.5 gap-2">
                        <span className="font-semibold text-gray-800 truncate">{r.label}</span>
                        <span className="font-bold tabular-nums text-gray-900 shrink-0">{formatCurrency(r.amount)}</span>
                    </div>
                    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full" style={{ width: `${(r.amount / max) * 100}%` }} />
                    </div>
                    {r.extra && <p className="text-[10px] text-gray-500 mt-1">{r.extra}</p>}
                </div>
            ))}
        </div>
    );
};

export function EventDetails() {
    const navigate = useNavigate();
    const { id } = useParams<{ id: string }>();
    const {
        events, transactions, eventLogs, eventPlans, accounts, deleteEvent, deleteEventPlan, allowIndividualEventExport, activeEventId, setActiveEventId,
    } = useFinanceStore(useShallow((s) => ({
        events: s.events, transactions: s.transactions, eventLogs: s.eventLogs, eventPlans: s.eventPlans, accounts: s.accounts,
        deleteEvent: s.deleteEvent, deleteEventPlan: s.deleteEventPlan, allowIndividualEventExport: s.allowIndividualEventExport,
        activeEventId: s.activeEventId, setActiveEventId: s.setActiveEventId,
    })));
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [tab, setTab] = useState<'spending' | 'plan' | 'months' | 'categories'>('spending');
    const [range, setRange] = useState<'all' | 'month'>('all');
    const [openPeriod, setOpenPeriod] = useState<string | null>(null);

    const event = useMemo(() => events.find((e) => e.id === id), [events, id]);
    const kind = event ? getEventKind(event, eventPlans) : 'tracker';
    const plans = useMemo(() => eventPlans.filter((p) => p.eventId === id).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()), [eventPlans, id]);
    const totals = useMemo<EventTotals | null>(
        () => (event && kind !== 'summary' ? computeEventTotals(event, transactions, eventLogs, eventPlans) : null),
        [event, kind, transactions, eventLogs, eventPlans]
    );
    const summary = useMemo(() => (event && kind === 'summary' ? computeSummary(event, transactions, accounts) : null), [event, kind, transactions, accounts]);

    if (!event) {
        return (
            <div className="text-center py-16">
                <p className="text-gray-500">This event no longer exists.</p>
                <button onClick={() => navigate('/events')} className="mt-4 text-blue-600 font-semibold">Back to events</button>
            </div>
        );
    }

    const status = getEventStatus(event);
    const isCurrent = activeEventId === event.id;
    const thisMonthKey = format(new Date(), 'yyyy-MM');
    const shownEntries = (totals?.entries ?? []).filter((e) => range === 'all' || format(new Date(e.date), 'yyyy-MM') === thisMonthKey);

    const handleExportPDF = async () => {
        const { generateEventPDF } = await import('../lib/pdfGenerator');
        generateEventPDF(event, transactions.filter((t) => t.eventId === id), eventLogs.filter((l) => l.eventId === id), plans, accounts);
    };
    const handleDelete = () => {
        deleteEvent(event.id);
        navigate('/events');
    };

    const over = totals?.remaining !== undefined && totals.remaining < 0;

    return (
        <div className="space-y-5 pb-24">
            {/* Header */}
            <header className="flex items-center justify-between">
                <button onClick={() => navigate('/events')} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                    <ArrowLeft size={22} />
                </button>
                <div className="flex gap-1">
                    {allowIndividualEventExport && kind !== 'summary' && (
                        <button onClick={handleExportPDF} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-full" aria-label="Export to PDF" title="Export to PDF">
                            <Download size={20} />
                        </button>
                    )}
                    <button onClick={() => navigate(`/events/edit/${id}`)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-full" aria-label="Edit event">
                        <Edit2 size={20} />
                    </button>
                    <button onClick={() => setShowDeleteConfirm(true)} className="p-2 text-red-600 hover:bg-red-50 rounded-full" aria-label="Delete event">
                        <Trash2 size={20} />
                    </button>
                </div>
            </header>

            {/* Hero */}
            <div className="rounded-3xl p-5 text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${event.color} 0%, ${event.color}cc 100%)` }}>
                <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-white/20 border border-white/25 flex items-center justify-center text-2xl shrink-0">{event.icon}</div>
                    <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/80">{KIND_LABEL[kind]}</p>
                        <h1 className="text-xl font-bold truncate">{event.name}</h1>
                        <p className="text-xs text-white/90 flex items-center gap-1 mt-0.5">
                            <Calendar size={12} />
                            {format(parseISO(event.startDate), 'dd MMM yyyy')}
                            {event.endDate ? ` – ${format(parseISO(event.endDate), 'dd MMM yyyy')}` : ' · ongoing'}
                            {status === 'upcoming' && ' · upcoming'}
                            {status === 'past' && ' · ended'}
                        </p>
                    </div>
                </div>

                {/* Headline */}
                <div className="mt-4 bg-white rounded-2xl p-4 text-gray-900">
                    {kind === 'budget' && totals && (
                        totals.budget !== undefined ? (
                            <>
                                <p className={cn('text-2xl font-extrabold tabular-nums', over ? 'text-rose-600' : 'text-emerald-600')}>
                                    {formatCurrency(Math.abs(totals.remaining!))} {over ? 'over budget' : 'left'}
                                </p>
                                <div className="h-2 bg-gray-100 rounded-full overflow-hidden mt-2.5">
                                    <div
                                        className={cn('h-full rounded-full', over ? 'bg-rose-500' : (totals.usedPct ?? 0) > 85 ? 'bg-amber-500' : 'bg-emerald-500')}
                                        style={{ width: `${Math.min(100, totals.usedPct ?? 0)}%` }}
                                    />
                                </div>
                                <p className="text-xs text-gray-600 mt-1.5 tabular-nums">
                                    {formatCurrency(totals.compared)} of {formatCurrency(totals.budget)} ({Math.round(totals.usedPct ?? 0)}%)
                                    {totals.daysLeft !== undefined && ` · ${totals.daysLeft} day${totals.daysLeft === 1 ? '' : 's'} left`}
                                    {totals.perDayLeft !== undefined && ` · ${formatCurrency(totals.perDayLeft)}/day`}
                                </p>
                            </>
                        ) : (
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Spent so far</p>
                                    <p className="text-2xl font-extrabold tabular-nums">{formatCurrency(totals.compared)}</p>
                                </div>
                                <button onClick={() => navigate(`/events/edit/${id}`)} className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold shrink-0">
                                    Set budget
                                </button>
                            </div>
                        )
                    )}
                    {kind === 'tracker' && totals && (
                        <>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Total spent</p>
                            <p className="text-2xl font-extrabold tabular-nums">{formatCurrency(totals.spent)}</p>
                            <p className="text-xs text-gray-600 mt-0.5 tabular-nums">
                                This month {formatCurrency(totals.thisMonthSpent)} · Last month {formatCurrency(totals.lastMonthSpent)}
                            </p>
                        </>
                    )}
                    {kind === 'summary' && summary && (
                        summary.latest ? (
                            <>
                                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">{summary.latest.label}</p>
                                <p className="text-2xl font-extrabold tabular-nums">{formatCurrency(summary.latest.total)}</p>
                                <p className="text-xs text-gray-600 mt-0.5 tabular-nums">
                                    Average {formatCurrency(summary.averagePerMonth)} / month · {summary.periods.length} month{summary.periods.length === 1 ? '' : 's'}
                                </p>
                            </>
                        ) : (
                            <p className="text-sm text-gray-600">Nothing matches yet. Entries appear here as soon as a matching transaction is added.</p>
                        )
                    )}
                </div>
                {event.description && <p className="text-sm text-white/90 mt-3 leading-relaxed">{event.description}</p>}
            </div>

            {/* Budget breakdown: how the compared figure is made up */}
            {kind === 'budget' && totals && (
                <div className="grid grid-cols-2 gap-2.5">
                    <Stat label="Spent" value={formatCurrency(totals.spent)} />
                    <Stat label="Received back" value={formatCurrency(totals.received)} tone={totals.received > 0 ? 'good' : 'muted'} />
                    <Stat
                        label={totals.budgetBasis === 'net' ? 'Your cost' : 'Counted for budget'}
                        value={formatCurrency(totals.compared)}
                        sub={totals.budgetBasis === 'net' ? 'spent − received back' : 'total spent'}
                    />
                    <Stat label="Budget" value={totals.budget !== undefined ? formatCurrency(totals.budget) : 'Not set'} tone={totals.budget !== undefined ? 'default' : 'muted'}
                        sub={!event.budget && totals.budget !== undefined ? 'total of plan items' : undefined} />
                </div>
            )}
            {kind === 'tracker' && totals && totals.received > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                    <Stat label="Received" value={formatCurrency(totals.received)} tone="good" />
                    <Stat label="Net" value={formatCurrency(totals.net)} sub="spent − received" />
                </div>
            )}

            {/* Current event switch */}
            {kind !== 'summary' && (
                <button
                    onClick={() => setActiveEventId(isCurrent ? null : event.id)}
                    className={cn('w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left', isCurrent ? 'bg-blue-50 border-blue-200' : 'bg-white border-gray-100')}
                >
                    <MapPin size={18} className={isCurrent ? 'text-blue-600' : 'text-gray-400'} />
                    <span className="flex-1">
                        <span className="block text-sm font-semibold text-gray-900">Add new transactions here automatically</span>
                        <span className="block text-[11px] text-gray-500">{isCurrent ? 'On: every new transaction is tagged to this event.' : 'Turn on while you are at this place or on this trip.'}</span>
                    </span>
                    <span className={cn('w-11 h-6 rounded-full relative shrink-0 transition-colors', isCurrent ? 'bg-blue-600' : 'bg-gray-300')}>
                        <span className={cn('absolute top-1 w-4 h-4 bg-white rounded-full transition-all', isCurrent ? 'left-6' : 'left-1')} />
                    </span>
                </button>
            )}

            {/* ---------- Trackers & budgets ---------- */}
            {totals && (
                <>
                    <Tabs
                        value={tab}
                        onChange={setTab}
                        options={kind === 'budget'
                            ? [['spending', 'Spending'], ['plan', `Plan${plans.length ? ` (${plans.length})` : ''}`], ['categories', 'By category']]
                            : [['spending', 'Spending'], ['months', 'By month'], ['categories', 'By category']]}
                    />

                    {tab === 'spending' && (
                        <section className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex p-0.5 bg-gray-100 rounded-lg">
                                    {(['all', 'month'] as const).map((r) => (
                                        <button key={r} onClick={() => setRange(r)} className={cn('px-3 py-1.5 text-xs font-bold rounded-md', range === r ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500')}>
                                            {r === 'all' ? 'All' : 'This month'}
                                        </button>
                                    ))}
                                </div>
                                <div className="flex gap-2">
                                    <button onClick={() => navigate(`/logs/new?eventId=${id}`)} className="px-3 py-2 bg-orange-50 text-orange-700 rounded-xl text-xs font-bold flex items-center gap-1" title="A manual entry that doesn't change any account balance">
                                        <NotebookPen size={14} /> Log
                                    </button>
                                    <button onClick={() => navigate(`/add?eventId=${id}`)} className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold flex items-center gap-1">
                                        <Plus size={14} /> Transaction
                                    </button>
                                </div>
                            </div>

                            {shownEntries.length === 0 ? (
                                <p className="text-center text-sm text-gray-400 py-10 bg-white rounded-2xl border border-dashed border-gray-200">
                                    {range === 'month' ? `Nothing in ${format(new Date(), 'MMMM yyyy')} yet.` : 'Nothing added yet.'}
                                </p>
                            ) : (
                                <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                                    {shownEntries.map((e) => (
                                        <button
                                            key={`${e.source}-${e.id}`}
                                            onClick={() => navigate(e.source === 'transaction' ? `/edit/${e.id}` : `/logs/edit/${e.id}`)}
                                            className="w-full flex items-center justify-between gap-3 p-3.5 text-left hover:bg-gray-50"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <span className={cn('p-2 rounded-full shrink-0', e.type === 'expense' ? 'bg-rose-50 text-rose-500' : 'bg-emerald-50 text-emerald-600')}>
                                                    {e.type === 'expense' ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="text-sm font-semibold text-gray-900 truncate flex items-center gap-1.5">
                                                        {e.title}
                                                        {e.hasBill && <Paperclip size={12} className="text-blue-500 shrink-0" />}
                                                        {e.source === 'log' && <span className="text-[9px] font-bold uppercase text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded shrink-0">Log</span>}
                                                    </p>
                                                    <p className="text-[11px] text-gray-500">{format(new Date(e.date), 'dd MMM yyyy')}{e.source === 'transaction' && e.category && e.title !== e.category ? ` · ${e.category}` : ''}</p>
                                                </div>
                                            </div>
                                            <span className={cn('text-sm font-bold tabular-nums shrink-0', e.type === 'expense' ? 'text-gray-900' : 'text-emerald-600')}>
                                                {e.type === 'expense' ? '−' : '+'}{formatCurrency(e.amount)}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </section>
                    )}

                    {tab === 'plan' && (
                        <section className="space-y-3">
                            <div className="flex items-center justify-between">
                                <p className="text-xs text-gray-500">
                                    {event.budget ? 'Planned items, for reference. The budget amount is set on the event.' : 'The budget is the total of these items.'}
                                </p>
                                <button onClick={() => navigate(`/plans/new?eventId=${id}`)} className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold flex items-center gap-1 shrink-0">
                                    <Plus size={14} /> Item
                                </button>
                            </div>
                            {plans.length === 0 ? (
                                <p className="text-center text-sm text-gray-400 py-10 bg-white rounded-2xl border border-dashed border-gray-200">
                                    No plan items yet, e.g. flights, hotel, food.
                                </p>
                            ) : (
                                <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                                    {plans.map((p) => (
                                        <div key={p.id} className="flex items-center justify-between gap-2 p-3.5">
                                            <button onClick={() => navigate(`/plans/edit/${p.id}`)} className="flex items-center gap-3 min-w-0 text-left flex-1">
                                                <span className="p-2 rounded-full bg-blue-50 text-blue-500 shrink-0"><Target size={16} /></span>
                                                <span className="min-w-0">
                                                    <span className="block text-sm font-semibold text-gray-900 truncate">{p.description}</span>
                                                    <span className="block text-[11px] text-gray-500">{format(parseISO(p.date), 'dd MMM yyyy')}</span>
                                                </span>
                                            </button>
                                            <span className="text-sm font-bold tabular-nums text-blue-700">{formatCurrency(p.amount)}</span>
                                            <button
                                                onClick={() => { if (confirm(`Delete the plan item "${p.description}"?`)) deleteEventPlan(p.id); }}
                                                className="p-1.5 text-gray-300 hover:text-red-500"
                                                aria-label={`Delete ${p.description}`}
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    ))}
                                    <div className="flex justify-between p-3.5 text-sm font-bold">
                                        <span>Total planned</span>
                                        <span className="tabular-nums">{formatCurrency(plans.reduce((s, p) => s + p.amount, 0))}</span>
                                    </div>
                                </div>
                            )}
                        </section>
                    )}

                    {tab === 'months' && (
                        <BarList
                            rows={totals.byMonth.map((m) => ({ key: m.key, label: m.label, amount: m.spent, extra: m.received > 0 ? `Received ${formatCurrency(m.received)}` : undefined }))}
                            empty="Nothing added yet."
                        />
                    )}
                    {tab === 'categories' && (
                        <BarList rows={totals.byCategory.map((c) => ({ key: c.name, label: c.name, amount: c.amount }))} empty="No spending yet." />
                    )}
                </>
            )}

            {/* ---------- Monthly summary ---------- */}
            {summary && (
                <section className="space-y-3">
                    <p className="text-xs text-gray-600 bg-white border border-gray-100 rounded-2xl p-3.5">
                        <span className="font-semibold text-gray-900">Counts: </span>
                        {describeSummaryRule(event, accounts)}. Updates automatically when you add, edit or delete a matching transaction.
                    </p>
                    {summary.periods.length > 0 && (
                        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                            {summary.periods.map((p) => {
                                const isOpen = openPeriod === p.key;
                                const periodTx = isOpen ? transactions.filter((t) => p.transactionIds.includes(t.id)).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()) : [];
                                return (
                                    <div key={p.key}>
                                        <button onClick={() => setOpenPeriod(isOpen ? null : p.key)} className="w-full flex items-center justify-between gap-3 p-3.5 text-left">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-gray-900">{p.label}</p>
                                                <p className="text-[11px] text-gray-500 truncate">{p.items.map((i) => i.label).join(', ')}</p>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="text-sm font-extrabold tabular-nums">{formatCurrency(p.total)}</span>
                                                <ChevronDown size={16} className={cn('text-gray-400 transition-transform', isOpen && 'rotate-180')} />
                                            </div>
                                        </button>
                                        {isOpen && (
                                            <div className="px-3.5 pb-3.5 space-y-3">
                                                <div className="bg-gray-50 rounded-xl divide-y divide-gray-100">
                                                    {p.items.map((i) => (
                                                        <div key={i.key} className="flex justify-between p-2.5 text-xs">
                                                            <span className="text-gray-700">{i.label}{i.count > 1 ? ` (${i.count})` : ''}</span>
                                                            <span className="font-bold tabular-nums">{formatCurrency(i.amount)}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                                <div className="space-y-1">
                                                    {periodTx.map((t) => (
                                                        <button key={t.id} onClick={() => navigate(`/edit/${t.id}`)} className="w-full flex justify-between text-[11px] text-gray-500 hover:text-gray-800">
                                                            <span>{format(new Date(t.date), 'dd MMM yyyy')} · {t.note || (t.type === 'transfer' ? accounts.find((a) => a.id === t.toAccountId)?.name : undefined) || t.category}</span>
                                                            <span className="tabular-nums">{formatCurrency(t.amount)}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            <div className="flex justify-between p-3.5 text-sm font-bold">
                                <span>Total</span>
                                <span className="tabular-nums">{formatCurrency(summary.total)}</span>
                            </div>
                        </div>
                    )}
                </section>
            )}

            {showDeleteConfirm && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setShowDeleteConfirm(false)}>
                    <div className="bg-white rounded-2xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
                        <h3 className="text-lg font-bold text-gray-900 mb-2">Delete “{event.name}”?</h3>
                        <p className="text-sm text-gray-600 mb-6">
                            {kind === 'summary'
                                ? 'Only the summary is removed. Your transactions are not touched.'
                                : 'Your transactions are kept, just no longer linked to this event. Its logs move to Standalone logs and its plan items are deleted.'}
                        </p>
                        <div className="flex gap-3">
                            <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 px-4 py-2.5 border border-gray-300 rounded-xl font-semibold text-gray-700">Cancel</button>
                            <button onClick={handleDelete} className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-xl font-semibold">Delete</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
