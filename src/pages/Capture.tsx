import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Copy, HelpCircle, Inbox } from 'lucide-react';
import { useFinanceStore, type CaptureOutcome } from '../store/useFinanceStore';
import { readCaptureLink } from '../lib/capture';
import { formatCurrency } from '../lib/utils';

/**
 * Where automations (MacroDroid) and the Android share sheet hand over a message.
 * Saves it to "To review" straight away (even if the app is locked) and removes it from the address.
 */
export function Capture() {
    const navigate = useNavigate();
    const captureMessage = useFinanceStore((s) => s.captureMessage);
    // Read once, on arrival (the address is cleared straight after)
    const [link] = useState(() => readCaptureLink(window.location.search, window.location.hash));
    const [outcome, setOutcome] = useState<CaptureOutcome | 'empty' | null>(link ? null : 'empty');
    const ran = useRef(false);

    useEffect(() => {
        const take = (next: ReturnType<typeof readCaptureLink>) => {
            navigate('/capture', { replace: true }); // the message shouldn't stay in the address bar or history
            if (next) void captureMessage(next.text, next.source).then(setOutcome);
        };
        if (!ran.current) {
            ran.current = true;
            take(link);
        }
        // A new message while this page is already open only changes the part after "#"
        const onHash = () => {
            const next = readCaptureLink('', window.location.hash);
            if (next) { setOutcome(null); take(next); }
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, [captureMessage, navigate, link]);

    const item = outcome && outcome !== 'empty' ? outcome.item : undefined;
    const summary = item && `${formatCurrency(item.parsed.amount)} ${item.parsed.kind === 'expense' ? 'paid' : 'received'}${item.parsed.party ? ` · ${item.parsed.party}` : ''}`;
    const view = !outcome ? { icon: Inbox, title: 'Reading…', text: '' }
        : outcome === 'empty' ? { icon: HelpCircle, title: 'Nothing was shared', text: 'Open this from a message or an automation.' }
        : outcome.result === 'added' ? { icon: CheckCircle2, title: 'Saved to review', text: summary }
        : outcome.result === 'merged' ? { icon: CheckCircle2, title: 'Joined with a message already waiting', text: summary }
        : outcome.result === 'duplicate' ? { icon: Copy, title: 'Already have this one', text: summary }
        : { icon: HelpCircle, title: 'No payment found in this message', text: 'OTPs, reminders, requests and offers are skipped.' };
    const Icon = view.icon;

    return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center text-center gap-4 px-6">
            <Icon size={44} className="text-blue-600" />
            <div>
                <h1 className="text-xl font-bold text-gray-900">{view.title}</h1>
                {view.text && <p className="text-sm text-gray-500 mt-1">{view.text}</p>}
            </div>
            <div className="flex gap-2">
                <button onClick={() => navigate('/review')} className="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold">Review now</button>
                <button onClick={() => navigate('/')} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-sm font-semibold">Home</button>
            </div>
            {outcome && outcome !== 'empty' && outcome.result === 'unreadable' && (
                <button onClick={() => navigate('/add')} className="text-xs font-semibold text-blue-600">Add it by hand</button>
            )}
        </div>
    );
}
