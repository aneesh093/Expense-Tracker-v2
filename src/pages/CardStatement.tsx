import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft, FileText, Lock } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useFinanceStore } from '../store/useFinanceStore';
import { partyKey } from '../lib/capture';
import { learnedCategory, matchRecorded, otherCard, parseStatement, type StatementChoice } from '../lib/statement';
import { readPdfLines, type PdfResult } from '../lib/statementPdf';
import { cn, formatCurrency } from '../lib/utils';

type Failure = Extract<PdfResult, { ok: false }>['reason'];
const PROBLEM: Partial<Record<Failure, string>> = {
    'no-text': 'This PDF is a picture of the bill, with no text to read. Use the original PDF from your bank’s email or website.',
    unreadable: 'This file couldn’t be opened. Choose the PDF from your bank’s email or website.',
    'wrong-password': 'That password didn’t open the bill. Try again.',
};

/** Read a credit card's PDF bill and add its transactions, after checking them. */
export function CardStatement() {
    const { id } = useParams();
    const navigate = useNavigate();
    const s = useFinanceStore(useShallow((st) => ({
        accounts: st.accounts, transactions: st.transactions, categories: st.categories, rules: st.captureRules,
        addStatementLines: st.addStatementLines, deleteTransaction: st.deleteTransaction, showNotice: st.showNotice,
    })));
    const card = s.accounts.find((a) => a.id === id);

    const [file, setFile] = useState<{ name: string; data: ArrayBuffer } | null>(null);
    const [password, setPassword] = useState('');
    const [problem, setProblem] = useState<Failure | null>(null);
    const [busy, setBusy] = useState(false);
    const [text, setText] = useState<string[] | null>(null);
    const [picked, setPicked] = useState<Record<number, boolean>>({});
    const [chosen, setChosen] = useState<Record<string, string>>({}); // by shop, so the same shop is set once

    const bill = useMemo(() => (text ? parseStatement(text) : null), [text]);
    const expenseCategories = s.categories.filter((c) => c.type === 'expense');
    const rows = useMemo(() => {
        if (!bill || !card) return [];
        const recorded = matchRecorded(bill.lines, s.transactions, card.id);
        const fallback = s.categories.find((c) => c.type === 'expense' && /^other|^misc/i.test(c.name))?.name ?? '';
        return bill.lines.map((line, i) => {
            const shop = partyKey(line.description);
            const known = chosen[shop] ?? learnedCategory(line.description, s.categories, s.rules);
            return {
                i, line, shop, recorded: recorded[i],
                category: known ?? fallback,
                known: !!known,
                on: line.kind !== 'payment' && (picked[i] ?? (!recorded[i] && !line.old)),
            };
        });
    }, [bill, card, s.transactions, s.categories, s.rules, picked, chosen]);

    const open = async (source: { name: string; data: ArrayBuffer }, pass?: string) => {
        setBusy(true);
        const result = await readPdfLines(source.data, pass);
        setBusy(false);
        if (result.ok) {
            setProblem(null);
            setPicked({});
            setChosen({});
            setText(result.lines);
        } else {
            setProblem(result.reason);
            setText(null);
        }
        if (result.ok || result.reason !== 'wrong-password') setPassword('');
    };
    const choose = async (f: File | undefined) => {
        if (!f) return;
        const source = { name: f.name, data: await f.arrayBuffer() };
        setFile(source);
        await open(source);
    };

    if (!card || card.type !== 'credit') {
        return (
            <div className="p-8 text-center space-y-3">
                <p className="text-sm text-gray-600">Bills can be uploaded for credit cards only.</p>
                <button onClick={() => navigate('/accounts')} className="text-sm font-semibold text-blue-600">Go to accounts</button>
            </div>
        );
    }

    const adding = rows.filter((r) => r.on);
    const missing = adding.filter((r) => !r.category).length;
    const change = adding.reduce((sum, r) => sum + (r.line.kind === 'refund' ? -r.line.amount : r.line.amount), 0);
    const elsewhere = otherCard(bill?.digits, card, s.accounts);
    const locked = problem === 'password' || problem === 'wrong-password';

    const save = () => {
        const lines: StatementChoice[] = adding.map((r) => ({
            kind: r.line.kind === 'refund' ? 'refund' : 'purchase',
            amount: r.line.amount, date: r.line.date, description: r.line.description, category: r.category, remember: r.known,
        }));
        const result = s.addStatementLines(card.id, lines);
        if (!result.ok) { alert(result.error); return; }
        navigate(`/accounts/${card.id}`, { replace: true });
        s.showNotice('info', `${lines.length} transaction${lines.length === 1 ? '' : 's'} added to ${card.name}.`, {
            label: 'Undo',
            run: () => result.ids.forEach((added) => s.deleteTransaction(added)),
        });
    };

    return (
        <div className="space-y-4 pb-32">
            <header className="flex items-center gap-2">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back"><ArrowLeft size={22} /></button>
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold text-gray-900">Upload bill</h1>
                    <p className="text-xs text-gray-500 truncate">{card.name}</p>
                </div>
            </header>

            <section className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
                <label className="flex items-center gap-3 p-3 rounded-xl border border-dashed border-gray-300 cursor-pointer hover:bg-gray-50 focus-within:ring-2 focus-within:ring-blue-500">
                    <FileText size={22} className="text-blue-600 shrink-0" />
                    <span className="min-w-0">
                        <span className="block text-sm font-semibold text-gray-900 truncate">{file ? file.name : 'Choose the bill (PDF)'}</span>
                        <span className="block text-[11px] text-gray-500">{file ? 'Tap to choose another' : 'Read on this device. The file isn’t uploaded or kept.'}</span>
                    </span>
                    <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} aria-label="Choose the bill"
                        onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
                </label>

                {locked && file && (
                    <form onSubmit={(e) => { e.preventDefault(); void open(file, password); }} className="space-y-2">
                        <label className="block text-xs font-semibold text-gray-600">
                            <span className="flex items-center gap-1.5 mb-1"><Lock size={13} /> This bill is locked. Enter its password</span>
                            <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)}
                                className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" />
                        </label>
                        <p className="text-[11px] text-gray-500">Your bank’s email says how it’s made up. It’s used once and not saved.</p>
                        <button type="submit" disabled={!password || busy} className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-40">Open bill</button>
                    </form>
                )}
                {busy && <p className="text-xs text-gray-500" role="status">Reading the bill…</p>}
                {problem && PROBLEM[problem] && <p className="text-xs text-rose-600" role="alert">{PROBLEM[problem]}</p>}
            </section>

            {bill && rows.length === 0 && (
                <p className="text-sm text-amber-700 bg-amber-50 rounded-2xl p-4">No transactions were found. This bank’s layout may be one the app can’t read yet. Nothing was added.</p>
            )}

            {bill && rows.length > 0 && (
                <>
                    {elsewhere && (
                        <p className="text-xs text-amber-700 bg-amber-50 rounded-2xl p-3">This bill’s card number ends in {bill.digits}, which looks like {elsewhere.name}, not {card.name}. Check before adding.</p>
                    )}
                    <section className="bg-white rounded-2xl border border-gray-100 p-4 space-y-2">
                        <dl className="grid grid-cols-3 gap-2 text-center">
                            {([['Purchases', bill.purchases], ['Refunds', bill.refunds], ['Payments', bill.payments]] as const).map(([label, value]) => (
                                <div key={label}>
                                    <dt className="text-[11px] text-gray-500">{label}</dt>
                                    <dd className="text-sm font-bold tabular-nums text-gray-900">{formatCurrency(value)}</dd>
                                </div>
                            ))}
                        </dl>
                        <p className={cn('text-xs text-center', bill.confirmed ? 'text-emerald-600' : 'text-amber-700')}>
                            {bill.confirmed ? 'Purchases match a total printed on the bill.' : 'Purchases don’t match a total printed on the bill. Compare them with it before adding.'}
                        </p>
                        {bill.unread.length > 0 && (
                            <details className="text-xs text-amber-700">
                                <summary className="cursor-pointer">{bill.unread.length} line{bill.unread.length === 1 ? '' : 's'} couldn’t be read. Add {bill.unread.length === 1 ? 'it' : 'them'} by hand if needed.</summary>
                                <ul className="mt-1 space-y-1">{bill.unread.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
                            </details>
                        )}
                    </section>

                    <ul className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                        {rows.map(({ i, line, shop, recorded, category, known, on }) => (
                            <li key={i} className="flex items-start gap-3 p-4">
                                <input type="checkbox" checked={on} disabled={line.kind === 'payment'} onChange={(e) => setPicked((p) => ({ ...p, [i]: e.target.checked }))}
                                    aria-label={`Add ${line.description} ${formatCurrency(line.amount)}`} className="mt-1 w-4 h-4 accent-blue-600 shrink-0 disabled:opacity-30" />
                                <div className={cn('flex-1 min-w-0 space-y-1', !on && 'opacity-60')}>
                                    <div className="flex items-start justify-between gap-3">
                                        <p className="text-sm font-semibold text-gray-900 break-words min-w-0">{line.description}</p>
                                        <p className={cn('text-sm font-bold tabular-nums shrink-0', line.kind === 'purchase' ? 'text-gray-900' : 'text-emerald-600')}>
                                            {line.kind === 'purchase' ? '−' : '+'}{formatCurrency(line.amount)}
                                        </p>
                                    </div>
                                    <p className="text-[11px] text-gray-500">{format(parseISO(line.date), 'd MMM yyyy')}{line.kind === 'refund' ? ' · Refund' : ''}</p>
                                    {line.kind === 'payment' && <p className="text-[11px] text-gray-600">{recorded ? 'Bill payment, already recorded.' : 'Bill payment, not spending. Record it with “Mark bill as paid”.'}</p>}
                                    {line.kind !== 'payment' && recorded && <p className="text-[11px] text-amber-700">Already in the app: {recorded.note || recorded.category}, {format(parseISO(recorded.date), 'd MMM')}</p>}
                                    {line.kind !== 'payment' && !recorded && line.old && <p className="text-[11px] text-amber-700">Much older than the rest of the bill. It may be from an EMI table.</p>}
                                    {on && (
                                        <select value={category} aria-label={`Category for ${line.description}`} onChange={(e) => setChosen((c) => ({ ...c, [shop]: e.target.value }))}
                                            className={cn('w-full sm:w-56 p-2 bg-gray-50 border rounded-lg text-xs text-gray-900', known ? 'border-gray-200' : 'border-amber-400')}>
                                            {!category && <option value="">Choose category</option>}
                                            {expenseCategories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                                        </select>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>

                    <div className="fixed bottom-20 md:bottom-6 left-0 right-0 md:left-64 px-4 z-30">
                        <div className="max-w-3xl mx-auto bg-white border border-gray-100 rounded-2xl shadow-lg p-3 space-y-2">
                            <p className="text-xs text-center text-gray-600">
                                {missing > 0 ? `Choose a category for ${missing} more.` : `Changes the card’s due by ${change < 0 ? '−' : '+'}${formatCurrency(Math.abs(change))}`}
                            </p>
                            <button onClick={save} disabled={adding.length === 0 || missing > 0 || busy}
                                className="w-full py-3 rounded-xl bg-blue-600 text-white font-bold disabled:opacity-40">
                                Add {adding.length} transaction{adding.length === 1 ? '' : 's'}
                            </button>
                        </div>
                    </div>
                </>
            )}

            {text && (
                <details className="text-[11px] text-gray-500 px-1">
                    <summary className="cursor-pointer">Text read from the bill</summary>
                    <pre className="mt-2 whitespace-pre-wrap break-words">{text.join('\n')}</pre>
                </details>
            )}
        </div>
    );
}
