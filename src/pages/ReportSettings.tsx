import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { cn } from '../lib/utils';

const Chips = ({ options, onToggle, empty }: { options: { label: string; value: string; on: boolean }[]; onToggle: (value: string) => void; empty?: string }) => (
    <div className="flex flex-wrap gap-2">
        {options.map((o) => (
            <button
                key={o.value}
                onClick={() => onToggle(o.value)}
                aria-pressed={o.on}
                className={cn('px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors',
                    o.on ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-white border-gray-200 text-gray-500 line-through decoration-gray-300')}
            >
                {o.label}
            </button>
        ))}
        {options.length === 0 && empty && <p className="text-xs text-gray-400 italic">{empty}</p>}
    </div>
);

const Section = ({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) => (
    <section>
        <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-2 px-1">{title}</h2>
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-4">{children}</div>
        {note && <p className="mt-2 px-1 text-[11px] text-gray-500">{note}</p>}
    </section>
);

/**
 * Everything about reports in one place: what they count, what the PDF contains, and the monthly PDF.
 * What the Reports screen shows is chosen on the screen itself (its options menu).
 */
export function ReportSettings() {
    const navigate = useNavigate();
    const s = useFinanceStore(useShallow((st) => ({
        accounts: st.accounts, events: st.events,
        toggleAccountReportInclusion: st.toggleAccountReportInclusion, toggleEventReportInclusion: st.toggleEventReportInclusion,
        pdfIncludeCharts: st.pdfIncludeCharts, setPdfIncludeCharts: st.setPdfIncludeCharts,
        pdfIncludeAccountSummary: st.pdfIncludeAccountSummary, setPdfIncludeAccountSummary: st.setPdfIncludeAccountSummary,
        pdfIncludeEventSummary: st.pdfIncludeEventSummary, setPdfIncludeEventSummary: st.setPdfIncludeEventSummary,
        pdfIncludeTransactions: st.pdfIncludeTransactions, setPdfIncludeTransactions: st.setPdfIncludeTransactions,
        autoMonthlyReport: st.autoMonthlyReport, setAutoMonthlyReport: st.setAutoMonthlyReport,
    })));

    const pdfParts = [
        { value: 'charts', label: 'Charts', on: s.pdfIncludeCharts, set: s.setPdfIncludeCharts },
        { value: 'accounts', label: 'Account summary', on: s.pdfIncludeAccountSummary, set: s.setPdfIncludeAccountSummary },
        { value: 'events', label: 'Event summary', on: s.pdfIncludeEventSummary, set: s.setPdfIncludeEventSummary },
        { value: 'transactions', label: 'Transaction list', on: s.pdfIncludeTransactions, set: s.setPdfIncludeTransactions },
    ];

    return (
        <div className="space-y-6 pb-24">
            <header className="flex items-center">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back">
                    <ArrowLeft size={22} />
                </button>
                <h1 className="ml-1 text-2xl font-bold text-gray-900">Reports</h1>
            </header>

            <Section title="Counted in reports" note="Anything switched off is left out of report totals, charts and PDFs. Tap to switch.">
                <div>
                    <p className="text-sm font-semibold text-gray-800 mb-2">Accounts</p>
                    <Chips
                        options={s.accounts.map((a) => ({ value: a.id, label: a.name, on: a.includeInReports !== false }))}
                        onToggle={s.toggleAccountReportInclusion}
                        empty="No accounts yet"
                    />
                </div>
                <div>
                    <p className="text-sm font-semibold text-gray-800 mb-2">Events</p>
                    <Chips
                        options={s.events.map((e) => ({ value: e.id, label: e.name, on: e.includeInReports !== false }))}
                        onToggle={s.toggleEventReportInclusion}
                        empty="No events yet"
                    />
                </div>
            </Section>

            <Section title="PDF includes" note="Used by Export PDF and the monthly PDF.">
                <Chips options={pdfParts} onToggle={(v) => { const p = pdfParts.find((x) => x.value === v); p?.set(!p.on); }} />
            </Section>

            <Section title="Monthly PDF">
                <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <span>
                        <span className="block text-sm font-semibold text-gray-800">Download last month's report automatically</span>
                        <span className="block text-[11px] text-gray-500">The first time the app opens in a new month, on one of your devices.</span>
                    </span>
                    <input
                        type="checkbox"
                        checked={s.autoMonthlyReport}
                        onChange={(e) => s.setAutoMonthlyReport(e.target.checked)}
                        className="w-5 h-5 shrink-0 accent-blue-600"
                    />
                </label>
            </Section>

            <p className="px-1 text-[11px] text-gray-500">
                To choose which sections the Reports screen shows, use the Report options button (the filter icon) next to Export PDF on that screen.
            </p>
        </div>
    );
}
