import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, TouchSensor, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Plus, Calendar, ArrowLeft, History, MapPin, X, NotebookPen } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { EventCard, type EventCardData } from '../components/EventCard';
import { computeEventTotals, computeSummary, getEventKind, getEventStatus } from '../lib/events';
import { cn, formatCurrency } from '../lib/utils';
import type { EventKind } from '../types';

const SECTIONS: { kind: EventKind; title: string; hint: string }[] = [
    { kind: 'budget', title: 'Trips & budgets', hint: 'See if you are over or under budget' },
    { kind: 'tracker', title: 'Places & trackers', hint: 'Running totals of what you spend there' },
    { kind: 'summary', title: 'Monthly summaries', hint: 'Built automatically from your transactions' },
];

export function Events() {
    const navigate = useNavigate();
    const { events, transactions, accounts, eventLogs, eventPlans, reorderList, activeEventId, setActiveEventId } = useFinanceStore(useShallow((s) => ({
        events: s.events, transactions: s.transactions, accounts: s.accounts, eventLogs: s.eventLogs, eventPlans: s.eventPlans,
        reorderList: s.reorderList, activeEventId: s.activeEventId, setActiveEventId: s.setActiveEventId,
    })));
    const [tab, setTab] = useState<'events' | 'logs'>('events');
    const [showEnded, setShowEnded] = useState(false);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    // Recomputed whenever transactions, logs or plans change (logs were previously missing here)
    const cards = useMemo<EventCardData[]>(() => {
        const now = new Date();
        return [...events]
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((event) => {
                const kind = getEventKind(event, eventPlans);
                return {
                    event,
                    kind,
                    status: getEventStatus(event, now),
                    isCurrent: event.id === activeEventId,
                    ...(kind === 'summary'
                        ? { summary: computeSummary(event, transactions, accounts) }
                        : { totals: computeEventTotals(event, transactions, eventLogs, eventPlans, now) }),
                };
            });
    }, [events, transactions, accounts, eventLogs, eventPlans, activeEventId]);

    const visible = cards.filter((c) => (showEnded ? c.status === 'past' : c.status !== 'past'));
    const endedCount = cards.filter((c) => c.status === 'past').length;
    const currentEvent = events.find((e) => e.id === activeEventId);

    const standaloneLogs = useMemo(
        () => eventLogs.filter((l) => !l.eventId).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
        [eventLogs]
    );

    const handleDragEnd = (kind: EventKind) => ({ active, over }: DragEndEvent) => {
        if (!over || active.id === over.id) return;
        const group = visible.filter((c) => c.kind === kind);
        const from = group.findIndex((c) => c.event.id === active.id);
        const to = group.findIndex((c) => c.event.id === over.id);
        if (from === -1 || to === -1) return;
        reorderList('events', arrayMove(group, from, to).map((c) => c.event.id));
    };

    return (
        <div className="space-y-5 pb-6">
            <header className="flex justify-between items-center">
                <div className="flex items-center">
                    <button onClick={() => navigate(-1)} className="p-2 -ml-2 mr-1 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                        <ArrowLeft size={22} />
                    </button>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">Events</h1>
                        <p className="text-xs text-gray-500">Trips, places and monthly totals</p>
                    </div>
                </div>
                <div className="flex gap-2">
                    {tab === 'events' && endedCount > 0 && (
                        <button
                            onClick={() => setShowEnded(!showEnded)}
                            className={cn('p-2.5 rounded-full transition-all', showEnded ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
                            aria-label={showEnded ? 'Show current events' : 'Show ended events'}
                            title={showEnded ? 'Show current events' : `Show ended events (${endedCount})`}
                        >
                            <History size={20} />
                        </button>
                    )}
                    <button
                        onClick={() => navigate(tab === 'events' ? '/events/new' : '/logs/new')}
                        className="p-2.5 bg-blue-600 text-white rounded-full shadow-sm hover:bg-blue-700 active:scale-95"
                        aria-label={tab === 'events' ? 'New event' : 'New log'}
                    >
                        <Plus size={20} />
                    </button>
                </div>
            </header>

            <div className="flex bg-gray-100 p-1 rounded-xl">
                {(['events', 'logs'] as const).map((t) => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={cn('flex-1 py-2 text-sm font-semibold rounded-lg transition-colors', tab === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500')}
                    >
                        {t === 'events' ? 'Events' : 'Standalone logs'}
                    </button>
                ))}
            </div>

            {tab === 'events' && (
                <>
                    {/* Where new transactions are going */}
                    {currentEvent && !showEnded && (
                        <div className="flex items-center gap-3 bg-blue-50 border border-blue-100 rounded-2xl p-3">
                            <MapPin size={18} className="text-blue-600 shrink-0" />
                            <p className="flex-1 text-xs text-blue-900 leading-snug">
                                New transactions are added to <strong>{currentEvent.icon} {currentEvent.name}</strong> automatically.
                            </p>
                            <button onClick={() => setActiveEventId(null)} className="text-xs font-semibold text-blue-700 flex items-center gap-0.5 shrink-0">
                                <X size={14} /> Stop
                            </button>
                        </div>
                    )}

                    {showEnded && <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider">Ended events</h2>}

                    {SECTIONS.map(({ kind, title, hint }) => {
                        const group = visible.filter((c) => c.kind === kind);
                        if (group.length === 0) return null;
                        return (
                            <section key={kind} className="space-y-2.5">
                                <div className="px-1">
                                    <h2 className="text-base font-bold text-gray-900">{title}</h2>
                                    <p className="text-[11px] text-gray-500">{hint}</p>
                                </div>
                                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd(kind)}>
                                    <SortableContext items={group.map((c) => c.event.id)} strategy={verticalListSortingStrategy}>
                                        <div className="space-y-2.5">
                                            {group.map((c) => (
                                                <EventCard key={c.event.id} data={c} onOpen={() => navigate(`/events/${c.event.id}`)} />
                                            ))}
                                        </div>
                                    </SortableContext>
                                </DndContext>
                            </section>
                        );
                    })}

                    {visible.length === 0 && (
                        <div className="text-center py-14 px-6 bg-white rounded-2xl border border-dashed border-gray-300">
                            <Calendar size={40} className="mx-auto text-gray-300 mb-3" />
                            <p className="text-sm font-semibold text-gray-800 mb-1">{showEnded ? 'No ended events' : 'No events yet'}</p>
                            {!showEnded && (
                                <>
                                    <p className="text-xs text-gray-500 mb-4">Track a trip against a budget, total up spends in a place, or get a monthly summary of your card bills.</p>
                                    <button onClick={() => navigate('/events/new')} className="bg-blue-600 text-white px-5 py-2 rounded-xl text-sm font-semibold active:scale-95">
                                        Create an event
                                    </button>
                                </>
                            )}
                        </div>
                    )}
                </>
            )}

            {tab === 'logs' && (
                <section className="space-y-2.5">
                    <p className="text-[11px] text-gray-500 px-1">Manual notes of money spent or received that don't belong to an event and don't change any account balance.</p>
                    {standaloneLogs.length === 0 ? (
                        <div className="text-center py-14 px-6 bg-white rounded-2xl border border-dashed border-gray-300">
                            <NotebookPen size={40} className="mx-auto text-gray-300 mb-3" />
                            <p className="text-sm font-semibold text-gray-800 mb-4">No standalone logs</p>
                            <button onClick={() => navigate('/logs/new')} className="bg-blue-600 text-white px-5 py-2 rounded-xl text-sm font-semibold active:scale-95">
                                Add a log
                            </button>
                        </div>
                    ) : (
                        standaloneLogs.map((log) => (
                            <button
                                key={log.id}
                                onClick={() => navigate(`/logs/edit/${log.id}`)}
                                className="w-full text-left bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between active:scale-[0.99]"
                            >
                                <div className="min-w-0 pr-2">
                                    <h3 className="text-sm font-semibold text-gray-900 truncate">{log.description}</h3>
                                    <p className="text-xs text-gray-500">{format(new Date(log.date), 'dd MMM yyyy')}</p>
                                </div>
                                <span className={cn('text-sm font-bold tabular-nums shrink-0', log.type === 'expense' ? 'text-gray-900' : 'text-emerald-600')}>
                                    {log.type === 'expense' ? '−' : '+'}{formatCurrency(log.amount)}
                                </span>
                            </button>
                        ))
                    )}
                </section>
            )}
        </div>
    );
}
