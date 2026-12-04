import { useEffect } from 'react';
import { AlertTriangle, Info, X } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { cn } from '../lib/utils';

/** Shows store notices (failed saves, mandates that couldn't run) at the top of every screen. */
export function NoticeBanner() {
    const notice = useFinanceStore((s) => s.notice);
    const dismissNotice = useFinanceStore((s) => s.dismissNotice);

    // A notice with a button (e.g. Undo) is only useful for a short while
    useEffect(() => {
        if (!notice?.action) return;
        const t = setTimeout(() => {
            if (useFinanceStore.getState().notice === notice) dismissNotice();
        }, 8000);
        return () => clearTimeout(t);
    }, [notice, dismissNotice]);

    if (!notice) return null;

    const isError = notice.kind === 'error';
    return (
        <div className="fixed top-0 inset-x-0 z-[9000] flex justify-center px-4 pt-3 pointer-events-none">
            <div
                role={isError ? 'alert' : 'status'}
                className={cn(
                    'pointer-events-auto max-w-md w-full flex items-start gap-3 rounded-2xl p-4 shadow-lg border text-sm',
                    isError ? 'bg-red-50 border-red-200 text-red-800' : 'bg-blue-50 border-blue-200 text-blue-800'
                )}
            >
                {isError ? <AlertTriangle size={18} className="shrink-0 mt-0.5" /> : <Info size={18} className="shrink-0 mt-0.5" />}
                <p className="flex-1 leading-snug">{notice.message}</p>
                {notice.action && (
                    <button
                        onClick={() => { notice.action!.run(); dismissNotice(); }}
                        className="shrink-0 font-bold underline underline-offset-2 px-1"
                    >
                        {notice.action.label}
                    </button>
                )}
                <button onClick={dismissNotice} aria-label="Dismiss" className="shrink-0 p-1 -m-1 rounded-full hover:bg-black/5">
                    <X size={16} />
                </button>
            </div>
        </div>
    );
}
