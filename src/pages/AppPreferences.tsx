import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Layers, Clock, Database, FileText, Layout, FileBarChart, ArrowUpDown, type LucideIcon } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { useShallow } from 'zustand/react/shallow';
import { type AccountOrderMode } from '../types';
import { cn } from '../lib/utils';
import { useState } from 'react';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../lib/theme';

type Tab = 'general' | 'reports';

type SettingRowProps = {
    icon: LucideIcon;
    title: string;
    description: string;
    children?: React.ReactNode;
    iconBg?: string;
    iconColor?: string;
};

const Toggle = ({ checked, onChange, color = "bg-blue-600" }: { checked: boolean, onChange: (val: boolean) => void, color?: string }) => (
    <button
        onClick={() => onChange(!checked)}
        className={cn(
            "w-11 h-6 rounded-full transition-colors relative flex-shrink-0",
            checked ? color : "bg-gray-200"
        )}
    >
        <span
            className={cn(
                "absolute top-1 w-4 h-4 rounded-full bg-white transition-transform",
                checked ? "left-6" : "left-1"
            )}
        />
    </button>
);

const SettingItem = ({ icon: Icon, title, description, children, iconBg = "bg-gray-100", iconColor = "text-gray-600" }: SettingRowProps) => (
    <div className="p-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
            <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", iconBg, iconColor)}>
                <Icon size={20} />
            </div>
            <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800 truncate">{title}</p>
                <p className="text-[10px] text-gray-500 line-clamp-1">{description}</p>
            </div>
        </div>
        <div className="ml-4">
            {children}
        </div>
    </div>
);

export function AppPreferences() {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState<Tab>('general');
    const [theme, setTheme] = useState<ThemeChoice>(getThemeChoice);

    const {
        showInvestmentAccounts, setShowInvestmentAccounts,
        showAuditTrail, setShowAuditTrail,
        reportSortBy, setReportSortBy,
        showEventsInReport, setShowEventsInReport,
        showLogsInReport, setShowLogsInReport,
        showManualInReport, setShowManualInReport,
        showCategorySummaryInReport, setShowCategorySummaryInReport,
        showBudgetAndLimitsInReport, setShowBudgetAndLimitsInReport,
        pdfIncludeCharts, setPdfIncludeCharts,
        pdfIncludeAccountSummary, setPdfIncludeAccountSummary,
        pdfIncludeTransactions, setPdfIncludeTransactions,
        pdfIncludeEventSummary, setPdfIncludeEventSummary,
        allowIndividualEventExport, setAllowIndividualEventExport,
        accountOrderMode, setAccountOrderMode
    } = useFinanceStore(useShallow((s) => ({ showInvestmentAccounts: s.showInvestmentAccounts, setShowInvestmentAccounts: s.setShowInvestmentAccounts, showAuditTrail: s.showAuditTrail, setShowAuditTrail: s.setShowAuditTrail, reportSortBy: s.reportSortBy, setReportSortBy: s.setReportSortBy, showEventsInReport: s.showEventsInReport, setShowEventsInReport: s.setShowEventsInReport, showLogsInReport: s.showLogsInReport, setShowLogsInReport: s.setShowLogsInReport, showManualInReport: s.showManualInReport, setShowManualInReport: s.setShowManualInReport, showCategorySummaryInReport: s.showCategorySummaryInReport, setShowCategorySummaryInReport: s.setShowCategorySummaryInReport, showBudgetAndLimitsInReport: s.showBudgetAndLimitsInReport, setShowBudgetAndLimitsInReport: s.setShowBudgetAndLimitsInReport, pdfIncludeCharts: s.pdfIncludeCharts, setPdfIncludeCharts: s.setPdfIncludeCharts, pdfIncludeAccountSummary: s.pdfIncludeAccountSummary, setPdfIncludeAccountSummary: s.setPdfIncludeAccountSummary, pdfIncludeTransactions: s.pdfIncludeTransactions, setPdfIncludeTransactions: s.setPdfIncludeTransactions, pdfIncludeEventSummary: s.pdfIncludeEventSummary, setPdfIncludeEventSummary: s.setPdfIncludeEventSummary, allowIndividualEventExport: s.allowIndividualEventExport, setAllowIndividualEventExport: s.setAllowIndividualEventExport, accountOrderMode: s.accountOrderMode, setAccountOrderMode: s.setAccountOrderMode })));

    return (
        <div className="flex flex-col min-h-screen bg-gray-50 pb-24">
            {/* Header */}
            <header className="bg-white px-4 py-4 flex items-center shadow-sm sticky top-0 z-10">
                <button
                    onClick={() => navigate(-1)}
                    className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                >
                    <ArrowLeft size={24} />
                </button>
                <div className="ml-2">
                    <h1 className="text-xl font-bold text-gray-900">App Preferences</h1>
                    <p className="text-[10px] text-gray-500 font-medium uppercase tracking-wider">Interface & Reports</p>
                </div>
            </header>

            <div className="p-4">
                {/* Tabs */}
                <div className="flex bg-gray-200/50 p-1 rounded-2xl mb-6">
                    {(['general', 'reports'] as Tab[]).map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={cn(
                                "flex-1 py-3 text-xs font-bold rounded-xl transition-all capitalize",
                                activeTab === tab
                                    ? "bg-white text-blue-600 shadow-sm"
                                    : "text-gray-500 hover:text-gray-700"
                            )}
                        >
                            {tab}
                        </button>
                    ))}
                </div>

                <div className="space-y-6">
                    {activeTab === 'general' && (
                        <section className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                            <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 px-1">Appearance</h2>
                            <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-2xl mb-6" role="radiogroup" aria-label="Appearance">
                                {([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([value, label]) => (
                                    <button
                                        key={value}
                                        role="radio"
                                        aria-checked={theme === value}
                                        onClick={() => { setTheme(value); setThemeChoice(value); }}
                                        className={cn('py-2.5 text-xs font-bold rounded-xl transition-all', theme === value ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500')}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 px-1">Display & Interface</h2>
                            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 divide-y divide-gray-50 overflow-hidden">
                                <SettingItem
                                    icon={Layout}
                                    title="Investment Accounts"
                                    description="Show investments tab and total net worth"
                                    iconBg="bg-blue-50"
                                    iconColor="text-blue-600"
                                >
                                    <Toggle checked={showInvestmentAccounts} onChange={setShowInvestmentAccounts} />
                                </SettingItem>
                                <SettingItem
                                    icon={Clock}
                                    title="Audit Trail"
                                    description="Track all changes and modifications"
                                    iconBg="bg-orange-50"
                                    iconColor="text-orange-600"
                                >
                                    <Toggle checked={showAuditTrail} onChange={setShowAuditTrail} color="bg-orange-500" />
                                </SettingItem>
                                <SettingItem
                                    icon={FileText}
                                    title="Allow individual event export"
                                    description="Export PDF for each event/log details"
                                    iconBg="bg-emerald-50"
                                    iconColor="text-emerald-600"
                                >
                                    <Toggle checked={allowIndividualEventExport} onChange={setAllowIndividualEventExport} color="bg-emerald-500" />
                                </SettingItem>
                                <SettingItem
                                    icon={ArrowUpDown}
                                    title="Account Ordering"
                                    description="Display order mode for accounts"
                                    iconBg="bg-teal-50"
                                    iconColor="text-teal-600"
                                >
                                    <div className="flex items-center space-x-2">
                                        <select
                                            value={accountOrderMode}
                                            onChange={(e) => setAccountOrderMode(e.target.value as AccountOrderMode)}
                                            className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 font-bold text-gray-700 focus:ring-2 focus:ring-blue-500"
                                        >
                                            <option value="custom">Custom (Drag & Drop)</option>
                                            <option value="name">Name (A → Z)</option>
                                            <option value="name-desc">Name (Z → A)</option>
                                            <option value="balance-desc">Balance (High → Low)</option>
                                            <option value="balance-asc">Balance (Low → High)</option>
                                        </select>
                                        <button
                                            onClick={() => navigate('/settings/account-order')}
                                            className="px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
                                        >
                                            Customize
                                        </button>
                                    </div>
                                </SettingItem>
                            </div>
                        </section>
                    )}

                    {activeTab === 'reports' && (
                        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                            <section>
                                <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 px-1">Report Logic</h2>
                                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 divide-y divide-gray-50 overflow-hidden">
                                    <SettingItem
                                        icon={Layers}
                                        title="Transaction Sorting"
                                        description="Order items by date or amount"
                                        iconBg="bg-indigo-50"
                                        iconColor="text-indigo-600"
                                    >
                                        <div className="flex bg-gray-100 p-1 rounded-lg">
                                            {(['date', 'amount'] as const).map((mode) => (
                                                <button
                                                    key={mode}
                                                    onClick={() => setReportSortBy(mode)}
                                                    className={cn(
                                                        "px-3 py-1 text-[10px] font-bold rounded-md transition-all capitalize",
                                                        reportSortBy === mode
                                                            ? "bg-white shadow-sm text-indigo-600"
                                                            : "text-gray-500 hover:text-gray-700"
                                                    )}
                                                >
                                                    {mode}
                                                </button>
                                            ))}
                                        </div>
                                    </SettingItem>
                                    <SettingItem
                                        icon={Clock}
                                        title="Include Events"
                                        description="Show event performance"
                                        iconBg="bg-blue-50"
                                        iconColor="text-blue-600"
                                    >
                                        <Toggle checked={showEventsInReport} onChange={setShowEventsInReport} />
                                    </SettingItem>
                                    <SettingItem
                                        icon={FileText}
                                        title="Log Expenses"
                                        description="Include manual log entries"
                                        iconBg="bg-orange-50"
                                        iconColor="text-orange-600"
                                    >
                                        <Toggle checked={showLogsInReport} onChange={setShowLogsInReport} color="bg-orange-500" />
                                    </SettingItem>
                                    <SettingItem
                                        icon={Clock}
                                        title="Manual Expenses"
                                        description="Show ad-hoc spend entries"
                                        iconBg="bg-pink-50"
                                        iconColor="text-pink-600"
                                    >
                                        <Toggle checked={showManualInReport} onChange={setShowManualInReport} color="bg-pink-500" />
                                    </SettingItem>
                                    <SettingItem
                                        icon={Layers}
                                        title="Category Summary"
                                        description="Show combined spend amounts per category"
                                        iconBg="bg-emerald-50"
                                        iconColor="text-emerald-600"
                                    >
                                        <Toggle checked={showCategorySummaryInReport} onChange={setShowCategorySummaryInReport} color="bg-emerald-500" />
                                    </SettingItem>
                                    <SettingItem
                                        icon={FileBarChart}
                                        title="Budget & Limits"
                                        description="Show category budgets and limit progress"
                                        iconBg="bg-teal-50"
                                        iconColor="text-teal-600"
                                    >
                                        <Toggle checked={showBudgetAndLimitsInReport} onChange={setShowBudgetAndLimitsInReport} color="bg-teal-500" />
                                    </SettingItem>
                                </div>
                            </section>

                            <section>
                                <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 px-1">PDF Export Settings</h2>
                                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 divide-y divide-gray-50 overflow-hidden">
                                    <SettingItem
                                        icon={FileBarChart}
                                        title="Include Charts"
                                        description="Visual spending breakdown"
                                        iconBg="bg-blue-50"
                                        iconColor="text-blue-600"
                                    >
                                        <Toggle checked={pdfIncludeCharts} onChange={setPdfIncludeCharts} />
                                    </SettingItem>
                                    <SettingItem
                                        icon={Database}
                                        title="Account Summary"
                                        description="Balance summary tables"
                                        iconBg="bg-teal-50"
                                        iconColor="text-teal-600"
                                    >
                                        <Toggle checked={pdfIncludeAccountSummary} onChange={setPdfIncludeAccountSummary} color="bg-teal-500" />
                                    </SettingItem>
                                    <SettingItem
                                        icon={Clock}
                                        title="Event Summary"
                                        description="Detailed event breakdown"
                                        iconBg="bg-blue-50"
                                        iconColor="text-blue-600"
                                    >
                                        <Toggle checked={pdfIncludeEventSummary} onChange={setPdfIncludeEventSummary} />
                                    </SettingItem>
                                    <SettingItem
                                        icon={Layers}
                                        title="Transaction List"
                                        description="Full itemized history"
                                        iconBg="bg-violet-50"
                                        iconColor="text-violet-600"
                                    >
                                        <Toggle checked={pdfIncludeTransactions} onChange={setPdfIncludeTransactions} color="bg-violet-500" />
                                    </SettingItem>
                                </div>
                            </section>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
