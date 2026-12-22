import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, MapPin, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { cn, formatCurrency } from '../lib/utils';
import type { Event, EventKind } from '../types';
import { monthChange, type EventStatus, type EventTotals, type SummaryResult } from '../lib/events';

export interface EventCardData {
    event: Event;
    kind: EventKind;
    status: EventStatus;
    totals?: EventTotals;      // trackers and budgets
    summary?: SummaryResult;   // summaries
    isCurrent: boolean;
}

const dateRange = (event: Event) =>
    `${format(parseISO(event.startDate), 'dd MMM yyyy')}${event.endDate ? ` – ${format(parseISO(event.endDate), 'dd MMM yyyy')}` : ' · ongoing'}`;

/** One event in the Events list: the headline figure depends on the event's kind. */
export function EventCard({ data, onOpen }: { data: EventCardData; onOpen: () => void }) {
    const { event, kind, status, totals, summary, isCurrent } = data;
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: event.id });

    const over = kind === 'budget' && totals?.remaining !== undefined && totals.remaining < 0;

    return (
        <div
            ref={setNodeRef}
            style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 50 : 'auto', position: isDragging ? 'relative' : undefined }}
            onClick={onOpen}
            role="button"
            className={cn(
                'bg-white p-4 rounded-2xl shadow-sm border border-gray-100 cursor-pointer active:scale-[0.99] transition-all',
                isCurrent && 'ring-2 ring-blue-500/60',
                isDragging && 'shadow-lg scale-[1.02]'
            )}
        >
            <div className="flex items-center gap-3">
                <div
                    {...attributes}
                    {...listeners}
                    onClick={(e) => e.stopPropagation()}
                    className="touch-none cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 -ml-1"
                    aria-label="Drag to reorder"
                >
                    <GripVertical size={18} />
                </div>
                <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0"
                    style={{ backgroundColor: `${event.color}22` }}
                >
                    {event.icon}
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-bold text-gray-900 truncate">{event.name}</h3>
                        {isCurrent && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-full shrink-0">
                                <MapPin size={10} /> Current
                            </span>
                        )}
                        {status === 'upcoming' && (
                            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded-full shrink-0">Upcoming</span>
                        )}
                        {status === 'past' && (
                            <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full shrink-0">Ended</span>
                        )}
                    </div>
                    <p className="text-[11px] text-gray-500 truncate mt-0.5">
                        {kind === 'summary' && summary
                            ? summary.latest
                                ? `Avg ${formatCurrency(summary.averagePerMonth)} / month`
                                : 'No matching payments yet'
                            : kind === 'tracker' && totals
                                ? `This month ${formatCurrency(totals.thisMonthSpent)}`
                                : dateRange(event)}
                    </p>
                    {kind === 'tracker' && totals && (totals.thisMonthSpent > 0 || totals.lastMonthSpent > 0) && (() => {
                        const { diff, pct } = monthChange(totals.thisMonthSpent, totals.lastMonthSpent);
                        return (
                            <p className="text-[11px] text-gray-500 truncate">
                                Last month {formatCurrency(totals.lastMonthSpent)}
                                {Math.abs(diff) >= 0.005 && (
                                    <span className={cn('ml-1.5 font-semibold', diff > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                                        {diff > 0 ? '↑' : '↓'} {pct !== undefined ? `${Math.abs(pct)}%` : formatCurrency(Math.abs(diff))}
                                    </span>
                                )}
                            </p>
                        );
                    })()}
                </div>

                {/* Headline figure */}
                <div className="text-right shrink-0 max-w-[45%]">
                    {kind === 'budget' && totals && (
                        totals.budget !== undefined ? (
                            <>
                                <p className={cn('text-sm font-extrabold tabular-nums', over ? 'text-rose-600' : 'text-emerald-600')}>
                                    {formatCurrency(Math.abs(totals.remaining!))}
                                </p>
                                <p className="text-[10px] font-semibold text-gray-500">{over ? 'over budget' : 'left'}</p>
                            </>
                        ) : (
                            <>
                                <p className="text-sm font-extrabold tabular-nums text-gray-900">{formatCurrency(totals.compared)}</p>
                                <p className="text-[10px] font-semibold text-gray-500">spent · no budget</p>
                            </>
                        )
                    )}
                    {kind === 'tracker' && totals && (
                        <>
                            {/* Net: what was spent less what came back in */}
                            <p className={cn('text-sm font-extrabold tabular-nums', totals.net < 0 ? 'text-emerald-600' : 'text-gray-900')}>
                                {totals.net < 0 ? '+' : ''}{formatCurrency(Math.abs(totals.net))}
                            </p>
                            <p className="text-[10px] font-semibold text-gray-500">
                                {totals.received > 0
                                    ? `net · ${formatCurrency(totals.spent)} out · ${formatCurrency(totals.received)} in`
                                    : 'net spent'}
                            </p>
                        </>
                    )}
                    {kind === 'summary' && summary && (
                        <>
                            <p className="text-sm font-extrabold tabular-nums text-gray-900">{formatCurrency(summary.latest?.total ?? 0)}</p>
                            <p className="text-[10px] font-semibold text-gray-500">{summary.latest?.label ?? '—'}</p>
                        </>
                    )}
                </div>
                <ChevronRight size={16} className="text-gray-300 shrink-0" />
            </div>

            {/* Budget progress */}
            {kind === 'budget' && totals?.budget !== undefined && (
                <div className="mt-3 pl-[3.25rem]">
                    <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                        <div
                            className={cn('h-full rounded-full', over ? 'bg-rose-500' : (totals.usedPct ?? 0) > 85 ? 'bg-amber-500' : 'bg-emerald-500')}
                            style={{ width: `${Math.min(100, totals.usedPct ?? 0)}%` }}
                        />
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1 tabular-nums">
                        {formatCurrency(totals.compared)} of {formatCurrency(totals.budget)}
                        {totals.daysLeft !== undefined && ` · ${totals.daysLeft} day${totals.daysLeft === 1 ? '' : 's'} left`}
                    </p>
                </div>
            )}
        </div>
    );
}
