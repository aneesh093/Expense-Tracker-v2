import { useNavigate, useParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useState, useMemo } from 'react';
import { ArrowLeft, Plane, MapPin, Repeat, Check } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import type { Event, EventKind, SummaryRule } from '../types';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { getEventKind } from '../lib/events';
import { cn, formatCurrency } from '../lib/utils';

const EVENT_ICONS = [
    '✈️', '🏝️', '🏨', '🎉', '💍', '🎁',
    '📍', '🏢', '🏠', '🏗️', '🚗', '⛽',
    '💳', '💰', '🏦', '📊', '🧾', '🔁',
    '🍽️', '🛍️', '🏥', '💊', '🎬', '🛠️', '👥', '💼',
];
const EVENT_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316'];

const KINDS: { kind: EventKind; icon: typeof Plane; title: string; text: string; example: string; defaultIcon: string }[] = [
    { kind: 'budget', icon: Plane, title: 'Trip or budget', text: 'Set a budget and see whether you are over or under as you spend.', example: 'Thailand trip, wedding, renovation', defaultIcon: '✈️' },
    { kind: 'tracker', icon: MapPin, title: 'Place or tracker', text: 'Add spends to it while you are there and see the running total.', example: 'Bangalore spends, home, transport', defaultIcon: '📍' },
    { kind: 'summary', icon: Repeat, title: 'Monthly summary', text: 'Totals matching transactions automatically, one entry per month.', example: 'All credit card bills paid', defaultIcon: '💳' },
];

const today = () => new Date().toISOString().split('T')[0];
const toInputDate = (isoDate?: string) => (isoDate ? isoDate.split('T')[0] : '');

const Label = ({ children, hint }: { children: React.ReactNode; hint?: string }) => (
    <div className="mb-1.5">
        <label className="block text-sm font-semibold text-gray-800">{children}</label>
        {hint && <p className="text-[11px] text-gray-500 leading-snug">{hint}</p>}
    </div>
);

const Toggle = ({ checked, onChange, title, text }: { checked: boolean; onChange: (v: boolean) => void; title: string; text: string }) => (
    <button type="button" onClick={() => onChange(!checked)} className="w-full flex items-center justify-between gap-3 bg-gray-50 rounded-xl p-3.5 text-left">
        <div>
            <p className="text-sm font-semibold text-gray-900">{title}</p>
            <p className="text-[11px] text-gray-500 leading-snug">{text}</p>
        </div>
        <span className={cn('w-11 h-6 rounded-full relative shrink-0 transition-colors', checked ? 'bg-blue-600' : 'bg-gray-300')}>
            <span className={cn('absolute top-1 w-4 h-4 bg-white rounded-full transition-all', checked ? 'left-6' : 'left-1')} />
        </span>
    </button>
);

const Chip = ({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button
        type="button"
        onClick={onClick}
        className={cn(
            'px-3 py-1.5 text-xs font-semibold rounded-full border flex items-center gap-1 transition-colors',
            selected ? 'bg-blue-50 border-blue-300 text-blue-700' : 'bg-white border-gray-200 text-gray-600'
        )}
    >
        {selected && <Check size={12} />}
        {children}
    </button>
);

/** Waits for the event being edited to exist, then mounts the form with its values. */
export function EventForm() {
    const { id } = useParams<{ id: string }>();
    const existing = useFinanceStore((s) => s.events.find((e) => e.id === id));
    if (id && !existing) {
        return <p className="text-center text-gray-500 py-16">This event no longer exists.</p>;
    }
    return <EventFormBody key={id ?? 'new'} existing={existing} />;
}

function EventFormBody({ existing }: { existing?: Event }) {
    const navigate = useNavigate();
    const id = existing?.id;
    const { eventPlans, accounts, categories, addEvent, updateEvent, activeEventId, setActiveEventId } = useFinanceStore(useShallow((s) => ({
        eventPlans: s.eventPlans, accounts: s.accounts, categories: s.categories,
        addEvent: s.addEvent, updateEvent: s.updateEvent, activeEventId: s.activeEventId, setActiveEventId: s.setActiveEventId,
    })));
    const isEditing = !!existing;

    // Fields start from the event being edited (or defaults for a new one)
    const [kind, setKind] = useState<EventKind | null>(() => (existing ? getEventKind(existing, eventPlans) : null));
    const [name, setName] = useState(existing?.name ?? '');
    const [description, setDescription] = useState(existing?.description ?? '');
    const [startDate, setStartDate] = useState(existing ? toInputDate(existing.startDate) : today());
    const [endDate, setEndDate] = useState(toInputDate(existing?.endDate));
    const [icon, setIcon] = useState(existing?.icon ?? KINDS[0].defaultIcon);
    const [color, setColor] = useState(existing?.color ?? EVENT_COLORS[0]);
    const [budget, setBudget] = useState(existing?.budget ? String(existing.budget) : '');
    const [netBasis, setNetBasis] = useState((existing?.budgetBasis ?? 'net') === 'net');
    const [makeCurrent, setMakeCurrent] = useState(!!existing && activeEventId === existing.id);
    const [rule, setRule] = useState<SummaryRule>(() => ({
        source: 'card-payments', accountIds: [], categoryNames: [], previousMonth: true, ...(existing?.summaryRule ?? {}),
    }));

    const plannedTotal = useMemo(() => eventPlans.filter((p) => p.eventId === id).reduce((s, p) => s + p.amount, 0), [eventPlans, id]);
    const cards = accounts.filter((a) => a.type === 'credit');
    const expenseCategories = categories.filter((c) => c.type === 'expense').sort((a, b) => a.name.localeCompare(b.name));

    const [isSaved, setIsSaved] = useState(false);
    const hasUnsavedChanges = !isSaved && (isEditing || name.trim() !== '' || description.trim() !== '');
    const { markAsSaved } = useUnsavedChanges(hasUnsavedChanges);

    const pickKind = (k: EventKind) => {
        setKind(k);
        if (!isEditing) {
            setIcon(KINDS.find((x) => x.kind === k)!.defaultIcon);
            // A summary is usually wanted for past months too, so count from the start of the year
            setStartDate(k === 'summary' ? `${new Date().getFullYear()}-01-01` : today());
        }
    };

    const toggleIn = (list: string[] | undefined, value: string) =>
        (list ?? []).includes(value) ? (list ?? []).filter((v) => v !== value) : [...(list ?? []), value];

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!kind) return;
        if (!name.trim()) return alert('Give the event a name.');
        if (endDate && endDate < startDate) return alert('The end date is before the start date.');
        const budgetValue = budget.trim() === '' ? undefined : parseFloat(budget);
        if (budgetValue !== undefined && (!Number.isFinite(budgetValue) || budgetValue < 0)) return alert('Enter a valid budget amount.');
        if (kind === 'summary' && rule.source === 'categories' && !(rule.categoryNames ?? []).length) {
            return alert('Choose at least one category to total up.');
        }

        const eventData: Event = {
            ...(existing ?? {}),   // keeps fields this form doesn't edit (order, report settings)
            id: id || crypto.randomUUID(),
            name: name.trim(),
            description: description.trim() || undefined,
            startDate: new Date(startDate).toISOString(),
            endDate: endDate ? new Date(endDate).toISOString() : undefined,
            color,
            icon,
            kind,
            budget: kind === 'budget' ? budgetValue : undefined,
            budgetBasis: kind === 'budget' ? (netBasis ? 'net' : 'gross') : undefined,
            summaryRule: kind === 'summary' ? rule : undefined,
        };

        markAsSaved();
        setIsSaved(true);
        if (isEditing) updateEvent(eventData.id, eventData);
        else addEvent(eventData);

        if (kind !== 'summary' && makeCurrent) setActiveEventId(eventData.id);
        else if (activeEventId === eventData.id) setActiveEventId(null);

        navigate(isEditing ? `/events/${eventData.id}` : '/events');
    };

    const inputCls = 'w-full px-3.5 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none';

    return (
        <div className="space-y-6 pb-8">
            <header className="flex items-center">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                    <ArrowLeft size={22} />
                </button>
                <h1 className="ml-1 text-xl font-bold text-gray-900">{isEditing ? 'Edit event' : 'New event'}</h1>
            </header>

            <form onSubmit={handleSubmit} className="space-y-6">
                {/* 1. What is it for */}
                <section className="space-y-2">
                    <Label>What do you want to track?</Label>
                    {KINDS.map((k) => (
                        <button
                            key={k.kind}
                            type="button"
                            onClick={() => pickKind(k.kind)}
                            className={cn(
                                'w-full flex items-start gap-3 p-3.5 rounded-2xl border-2 text-left transition-colors',
                                kind === k.kind ? 'border-blue-500 bg-blue-50/60' : 'border-gray-200 bg-white'
                            )}
                        >
                            <span className={cn('p-2 rounded-xl shrink-0', kind === k.kind ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600')}>
                                <k.icon size={18} />
                            </span>
                            <span className="min-w-0">
                                <span className="block text-sm font-bold text-gray-900">{k.title}</span>
                                <span className="block text-xs text-gray-600 leading-snug">{k.text}</span>
                                <span className="block text-[11px] text-gray-400 mt-0.5">e.g. {k.example}</span>
                            </span>
                        </button>
                    ))}
                </section>

                {kind && (
                    <>
                        {/* 2. Basics */}
                        <section className="space-y-4">
                            <div>
                                <Label>Name</Label>
                                <input
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder={kind === 'budget' ? 'e.g. Thailand trip' : kind === 'tracker' ? 'e.g. Bangalore spends' : 'e.g. Credit card bills'}
                                    className={inputCls}
                                    autoFocus={!isEditing}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <Label>{kind === 'summary' ? 'Count from' : 'Start date'}</Label>
                                    <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} required />
                                </div>
                                <div>
                                    <Label>End date</Label>
                                    <input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
                                    <p className="text-[10px] text-gray-400 mt-1">{endDate ? '' : 'Empty = ongoing'}</p>
                                </div>
                            </div>
                        </section>

                        {/* 3. Kind-specific */}
                        {kind === 'budget' && (
                            <section className="space-y-3">
                                <div>
                                    <Label hint={plannedTotal > 0 ? `Leave empty to use your plan items' total (${formatCurrency(plannedTotal)}).` : 'You can also add plan items (flights, hotel…) later; their total is used when this is empty.'}>
                                        Budget
                                    </Label>
                                    <div className="relative">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                                        <input type="number" inputMode="decimal" min="0" step="0.01" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="0" className={cn(inputCls, 'pl-8')} />
                                    </div>
                                </div>
                                <Toggle
                                    checked={netBasis}
                                    onChange={setNetBasis}
                                    title="Money received back lowers the cost"
                                    text="E.g. friends paying their share. Off = compare the budget with everything you spent."
                                />
                            </section>
                        )}

                        {kind !== 'summary' && (
                            <Toggle
                                checked={makeCurrent}
                                onChange={setMakeCurrent}
                                title="Add new transactions here automatically"
                                text="Use while you're at this place or on this trip. You can still change the event on each transaction."
                            />
                        )}

                        {kind === 'summary' && (
                            <section className="space-y-4">
                                <div>
                                    <Label>Total up</Label>
                                    <div className="grid grid-cols-2 gap-2">
                                        {([['card-payments', 'Card bill payments'], ['categories', 'Spending in categories']] as const).map(([value, label]) => (
                                            <button
                                                key={value}
                                                type="button"
                                                onClick={() => setRule({ ...rule, source: value })}
                                                className={cn('py-2.5 px-3 rounded-xl border-2 text-xs font-semibold', rule.source === value ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600')}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {rule.source === 'card-payments' ? (
                                    <div>
                                        <Label hint="Leave all unselected to include every credit card, including ones you add later.">Cards</Label>
                                        {cards.length === 0 ? (
                                            <p className="text-xs text-gray-500 bg-gray-50 rounded-xl p-3">You don't have any credit card accounts yet.</p>
                                        ) : (
                                            <div className="flex flex-wrap gap-2">
                                                {cards.map((c) => (
                                                    <Chip key={c.id} selected={(rule.accountIds ?? []).includes(c.id)} onClick={() => setRule({ ...rule, accountIds: toggleIn(rule.accountIds, c.id) })}>
                                                        {c.name}
                                                    </Chip>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div>
                                        <Label>Categories</Label>
                                        <div className="flex flex-wrap gap-2">
                                            {expenseCategories.map((c) => (
                                                <Chip key={c.id} selected={(rule.categoryNames ?? []).includes(c.name)} onClick={() => setRule({ ...rule, categoryNames: toggleIn(rule.categoryNames, c.name) })}>
                                                    {c.name}
                                                </Chip>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <Toggle
                                    checked={!!rule.previousMonth}
                                    onChange={(v) => setRule({ ...rule, previousMonth: v })}
                                    title="Count as the previous month"
                                    text={rule.source === 'card-payments'
                                        ? 'A bill paid on 1 Dec shows as November’s card spend.'
                                        : 'Spending in December shows under November.'}
                                />
                            </section>
                        )}

                        {/* 4. Look */}
                        <section className="space-y-4">
                            <div>
                                <Label>Icon</Label>
                                <div className="grid grid-cols-7 sm:grid-cols-9 gap-1.5">
                                    {EVENT_ICONS.map((i) => (
                                        <button
                                            key={i}
                                            type="button"
                                            onClick={() => setIcon(i)}
                                            className={cn('aspect-square text-xl rounded-xl border-2', icon === i ? 'border-blue-500 bg-blue-50' : 'border-transparent bg-gray-50')}
                                            aria-label={`Icon ${i}`}
                                        >
                                            {i}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <Label>Colour</Label>
                                <div className="flex gap-2 flex-wrap">
                                    {EVENT_COLORS.map((c) => (
                                        <button
                                            key={c}
                                            type="button"
                                            onClick={() => setColor(c)}
                                            className={cn('w-9 h-9 rounded-full border-2 transition-transform', color === c ? 'border-gray-900 scale-110' : 'border-white')}
                                            style={{ backgroundColor: c }}
                                            aria-label={`Colour ${c}`}
                                        />
                                    ))}
                                </div>
                            </div>
                            <div>
                                <Label>Notes (optional)</Label>
                                <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={cn(inputCls, 'resize-none')} />
                            </div>
                        </section>

                        <button type="submit" className="w-full py-3.5 bg-blue-600 text-white rounded-2xl font-bold shadow-sm active:scale-[0.99]">
                            {isEditing ? 'Save changes' : 'Create event'}
                        </button>
                    </>
                )}
            </form>
        </div>
    );
}
