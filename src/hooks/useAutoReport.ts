import { useEffect } from 'react';
import { format } from 'date-fns';
import { useFinanceStore } from '../store/useFinanceStore';
import { db } from '../lib/db';
import { whenUpToDate } from '../lib/sync';
import { monthToAutoReport, openingBalances, reportAccounts, reportBreakdown, reportEventLogs, reportTotals, reportTransactions } from '../lib/report';

/** Synced, so with several devices only the first one opened in a new month downloads the report. */
const LAST_REPORT_KEY = 'auto-report-last-month';

/**
 * The first time the app is opened in a new month, download last month's report as a PDF,
 * with the same figures and options as exporting it from the Reports screen.
 */
export function useAutoReport() {
    // Subscribe only to initialization; read data via getState() when the check runs,
    // so the app root doesn't re-render on every store change.
    const isInitialized = useFinanceStore((state) => state.isInitialized);

    useEffect(() => {
        if (!isInitialized) return;
        let running = false;

        const check = async () => {
            if (running) return;
            running = true;
            try {
                if (!useFinanceStore.getState().autoMonthlyReport) return; // switched off in Settings → Reports
                const lastDone = (await db.settings.get(LAST_REPORT_KEY))?.value;
                const month = monthToAutoReport(new Date(), lastDone);
                if (!month) return;
                // Reports made on this device by the older version (on the month's last day) count as done
                if (localStorage.getItem(`auto-report-${month.label}`)) {
                    await db.settings.put({ id: LAST_REPORT_KEY, value: month.key });
                    return;
                }

                const state = useFinanceStore.getState();
                const { transactions, accounts, categories, events, eventLogs, getCreditCardStats } = state;
                const periodTransactions = reportTransactions(transactions, accounts, events, month.start, month.end)
                    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
                const periodLogs = reportEventLogs(eventLogs, events, month.start, month.end);

                // Mark it done first, so a second device or a later check doesn't download it again
                await db.settings.put({ id: LAST_REPORT_KEY, value: month.key });
                if (periodTransactions.length === 0 && periodLogs.length === 0) return; // nothing to report (e.g. a new user)

                const totals = reportTotals(periodTransactions, state.showEventsInReport || state.showLogsInReport ? periodLogs : [], accounts);
                const { generateReportPDF } = await import('../lib/pdfGenerator');
                generateReportPDF({
                    title: 'Monthly Financial Report',
                    period: month.label,
                    ...totals,
                    transactions: periodTransactions,
                    eventLogs: periodLogs,
                    accounts: reportAccounts(accounts),
                    allAccounts: accounts.filter((a) => a.includeInNetWorth !== false),
                    categories,
                    events: events.filter((e) => e.includeInReports !== false),
                    chartData: reportBreakdown(periodTransactions, accounts, categories),
                    manualChartData: reportBreakdown(periodTransactions, accounts, categories, { manual: true }),
                    openingBalances: openingBalances(accounts, transactions, month.start, (id, asOf) => {
                        const { billed, unbilled } = getCreditCardStats(id, asOf);
                        return billed + unbilled;
                    }),
                    summaryTransactions: transactions.filter((t) => {
                        const d = new Date(t.date);
                        return d >= month.start && d <= month.end;
                    }),
                    exportOptions: {
                        includeCharts: state.pdfIncludeCharts,
                        includeAccountSummary: state.pdfIncludeAccountSummary,
                        includeTransactions: state.pdfIncludeTransactions,
                        includeEventSummary: state.pdfIncludeEventSummary,
                    },
                });
                console.info(`Monthly report for ${month.label} downloaded (${format(new Date(), 'PPpp')})`);
            } catch (e) {
                console.error('Monthly report failed', e);
            } finally {
                running = false;
            }
        };

        // Wait for synced data first, so the report is complete and another device's "done" mark is seen
        whenUpToDate(() => { void check(); });
        // Re-check now and then, so an app left open across the month boundary still makes the report
        const interval = setInterval(check, 30 * 60 * 1000);
        return () => clearInterval(interval);
    }, [isInitialized]);
}
