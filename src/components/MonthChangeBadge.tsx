import { monthChange } from '../lib/events';
import { cn, formatCurrency } from '../lib/utils';

/** "↑ 20%" in red when spending went up on last month, "↓ 50%" in green when it went down; nothing if unchanged. */
export function MonthChangeBadge({ thisMonth, lastMonth, className }: { thisMonth: number; lastMonth: number; className?: string }) {
    const { diff, pct } = monthChange(thisMonth, lastMonth);
    if (Math.abs(diff) < 0.005) return null;
    return (
        <span className={cn('font-semibold tabular-nums', diff > 0 ? 'text-rose-600' : 'text-emerald-600', className)}>
            {diff > 0 ? '↑' : '↓'} {pct !== undefined ? `${Math.abs(pct)}%` : formatCurrency(Math.abs(diff))}
        </span>
    );
}
