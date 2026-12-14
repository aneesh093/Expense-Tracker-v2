import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { parseMessage } from '../lib/messageParse';
import { formatCurrency } from '../lib/utils';

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section>
        <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-2 px-1">{title}</h2>
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3 text-sm text-gray-700">{children}</div>
    </section>
);

function CopyLink({ label, value }: { label: string; value: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <div>
            <p className="text-[11px] font-semibold text-gray-500 mb-1">{label}</p>
            <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate text-xs bg-gray-50 border border-gray-200 rounded-lg px-2 py-2">{value}</code>
                <button onClick={() => { void navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                    className="shrink-0 flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg px-2.5 py-2" aria-label={`Copy ${label}`}>
                    <Copy size={14} />{copied ? 'Copied' : 'Copy'}
                </button>
            </div>
        </div>
    );
}

/** How to have bank SMS and UPI app notifications land in "To review", plus a box to try a message. */
export function CaptureSettings() {
    const navigate = useNavigate();
    const captureMessage = useFinanceStore((s) => s.captureMessage);
    const waiting = useFinanceStore((s) => s.captured.length);
    const [text, setText] = useState('');
    const [result, setResult] = useState('');
    const parsed = text.trim() ? parseMessage(text) : undefined;
    const base = `${window.location.origin}/capture#src=`;

    const addPasted = async () => {
        const outcome = await captureMessage(text.trim(), 'paste');
        setResult({ added: 'Added to review.', merged: 'Joined with a payment already waiting.', duplicate: 'Already have this one.', unreadable: 'No payment found in this message.' }[outcome.result]);
        if (outcome.result !== 'unreadable') setText('');
    };

    return (
        <div className="space-y-6 pb-24">
            <header className="flex items-center">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back"><ArrowLeft size={22} /></button>
                <h1 className="text-2xl font-bold text-gray-900 ml-2">Auto-add payments</h1>
            </header>

            <Section title="How it works">
                <p>Your phone passes each bank SMS and UPI app notification (GPay, PhonePe, Paytm) to this app. Payments wait in <b>To review</b>, with the account and category filled in where it can tell. Nothing is recorded until you tap Add.</p>
                <p>The app remembers your choices: pick the account for a card once, or the category for a shop once, and it's filled in next time. The bank SMS and the GPay notification for the same payment become one entry.</p>
                <button onClick={() => navigate('/review')} className="text-sm font-semibold text-blue-600">Open To review{waiting ? ` (${waiting})` : ''} →</button>
            </Section>

            <Section title="Try a message">
                <textarea value={text} onChange={(e) => { setText(e.target.value); setResult(''); }} rows={4}
                    placeholder="Paste a bank SMS or a payment notification" aria-label="Message to read"
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm" />
                {parsed === null && <p className="text-xs text-rose-600">No payment found. OTPs, reminders, requests and offers are skipped.</p>}
                {parsed && (
                    <p className="text-xs text-gray-600">
                        Reads as: <b>{formatCurrency(parsed.amount)} {parsed.kind === 'expense' ? 'paid' : 'received'}</b>
                        {parsed.party && <> · {parsed.party}</>}{parsed.bank && <> · {parsed.bank}</>}{parsed.digits && <> ••{parsed.digits}</>}
                        {parsed.via === 'card' && ' (card)'}
                    </p>
                )}
                {result && <p className="text-xs text-gray-600">{result}</p>}
                <button onClick={() => void addPasted()} disabled={!parsed} className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-40">Add to review</button>
            </Section>

            <Section title="Set up on Android (once)">
                <ol className="list-decimal pl-5 space-y-2">
                    <li>Install this app on your phone: open it in Chrome, menu ⋮ → <b>Install app</b>. Links then open in the app.</li>
                    <li>Install <b>MacroDroid</b> from the Play Store and allow it to read SMS and notifications when it asks.</li>
                    <li>
                        Make a macro <b>“Bank SMS”</b>: trigger <b>SMS Received</b> (any sender; optionally only texts containing “Rs” or “INR”).
                        Action <b>Open Website / URL</b> with the link below, then insert the magic text <b>[sms_message]</b> at its end.
                        Add <b>Wait 2 seconds</b> and <b>Launch Home Screen</b>, so the app closes again by itself.
                    </li>
                    <li>
                        Make a macro <b>“UPI apps”</b>: trigger <b>Notification Received</b> from Google Pay, PhonePe, Paytm (and your bank apps).
                        Same actions, with the second link and the magic text <b>[notification_title] [notification]</b>.
                    </li>
                    <li>Send yourself ₹1 or wait for the next payment, then check <b>To review</b>.</li>
                </ol>
                <CopyLink label="Link for bank SMS" value={`${base}sms&text=`} />
                <CopyLink label="Link for app notifications" value={`${base}notification&text=`} />
                <p className="text-[11px] text-gray-500">If messages arrive garbled, turn on “URL encode” for the magic text in MacroDroid.</p>
            </Section>

            <Section title="Without MacroDroid">
                <p>Long-press a bank SMS → <b>Share</b> → <b>Finance</b>. It's added to To review the same way.</p>
            </Section>

            <Section title="Privacy">
                <p>The message goes after “#” in the link, a part browsers never send to any server. It's kept on this device (and in your own sync, if on) so it can be reviewed, and removed a month after you review it. OTPs and other non-payment texts are ignored and not kept.</p>
            </Section>
        </div>
    );
}
