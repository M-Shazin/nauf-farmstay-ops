import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  CeoIndividualResortsSection,
  type LedgerQuickFilter,
} from '../components/CeoIndividualResortsSection';
import { CeoOverallSection } from '../components/CeoOverallSection';
import { CeoYearlyComparisonSection } from '../components/CeoYearlyComparisonSection';
import { fetchCeoAvailableYears } from '../lib/analytics';
import type { AnalyticsSubTab } from '../types/analytics';
import type { UserRole } from '../types/auth';

interface AnalyticsPageProps {
  role: UserRole;
}

const DEFAULT_FALLBACK_YEAR = new Date().getFullYear();

export function AnalyticsPage({ role }: AnalyticsPageProps) {
  const [subTab, setSubTab] = useState<AnalyticsSubTab>('overall');
  const [availableYears, setAvailableYears] = useState<number[]>(() =>
    Array.from(new Set([2027, DEFAULT_FALLBACK_YEAR])).sort((a, b) => b - a)
  );
  const [overallYear, setOverallYear] = useState<number>(DEFAULT_FALLBACK_YEAR);
  const [ledgerYear, setLedgerYear] = useState<number | 'all'>(
    DEFAULT_FALLBACK_YEAR
  );
  const [ledgerQuickFilter, setLedgerQuickFilter] =
    useState<LedgerQuickFilter>('all');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (role !== 'ceo') return;

    let cancelled = false;
    void fetchCeoAvailableYears()
      .then((years) => {
        if (cancelled || years.length === 0) return;
        setAvailableYears(years);
        const preferred = years.includes(DEFAULT_FALLBACK_YEAR)
          ? DEFAULT_FALLBACK_YEAR
          : years[0];
        setOverallYear((prev) => (years.includes(prev) ? prev : preferred));
        setLedgerYear((prev) =>
          prev === 'all' || years.includes(prev) ? prev : preferred
        );
      })
      .catch(() => {
        // Individual sections handle and report RPC errors cleanly
      });

    return () => {
      cancelled = true;
    };
  }, [role]);

  const handleDrilldownMissingOwner = useCallback((year: number) => {
    setLedgerYear(year);
    setLedgerQuickFilter('missing_owner');
    setSubTab('bookings');
  }, []);

  const handleOwnerAmountUpdated = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  if (role !== 'ceo') {
    return (
      <section className="px-4 pt-5 pb-4">
        <div
          role="alert"
          className="rounded-[20px] p-4 space-y-2 border"
          style={{
            backgroundColor: 'var(--color-terracotta)',
            borderColor: 'var(--color-deep-rust)',
            color: 'var(--color-deep-rust)',
          }}
        >
          <div className="flex items-center gap-2">
            <ShieldAlert size={18} strokeWidth={2} aria-hidden="true" />
            <h1 className="text-[16px] font-semibold">Access Restricted</h1>
          </div>
          <p className="text-[14px] leading-relaxed">
            Insights and profit analytics are strictly restricted to CEO
            accounts.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="pb-4 md:px-6 lg:px-8 md:pt-6 space-y-4 md:space-y-5">
      {/* Forest Ink Header & 3-Tab Switcher */}
      <header
        className="px-4 md:px-6 pt-5 pb-4 md:py-5 space-y-4 md:rounded-[20px] md:space-y-0 md:flex md:items-center md:justify-between md:gap-4"
        style={{ backgroundColor: 'var(--color-forest-ink)' }}
      >
        <div className="flex items-center justify-between md:justify-start gap-3">
          <h1 className="ops-screen-title ops-screen-title--on-forest">
            Insights
          </h1>
          <span
            className="ops-pill"
            style={{
              backgroundColor: 'rgba(232, 254, 133, 0.14)',
              color: 'var(--color-vivid-lime)',
              border: '1px solid rgba(232, 254, 133, 0.35)',
            }}
          >
            <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
            CEO Only
          </span>
        </div>

        {/* 100px-radius 3-Tab Switcher */}
        <div
          role="tablist"
          aria-label="Insights views"
          className="relative grid grid-cols-3 gap-1 rounded-full border p-1 md:w-[340px] md:shrink-0"
          style={{
            borderRadius: 'var(--radius-pill)',
            backgroundColor: 'rgba(241, 239, 223, 0.12)',
            borderColor: 'rgba(195, 205, 167, 0.25)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              width: 'calc((100% - 8px) / 3)',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: 'var(--color-vivid-lime)',
              transform: `translateX(${
                subTab === 'overall' ? 0 : subTab === 'yearly' ? 100 : 200
              }%)`,
            }}
          />
          {(
            [
              { id: 'overall', label: 'Resorts' },
              { id: 'yearly', label: 'Monthly' },
              { id: 'bookings', label: 'Profit Log' },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(tab.id)}
                className="relative z-10 rounded-full border-0 bg-transparent py-2 text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                style={{
                  borderRadius: 'var(--radius-pill)',
                  color: active
                    ? 'var(--color-forest-ink)'
                    : 'var(--color-bone)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <div key={subTab} className="ops-animate-fade-in px-4 md:px-0">
        {subTab === 'overall' && (
          <CeoOverallSection
            availableYears={availableYears}
            selectedYear={overallYear}
            onSelectYear={setOverallYear}
            onDrilldownMissingOwner={handleDrilldownMissingOwner}
            refreshKey={refreshKey}
          />
        )}

        {subTab === 'yearly' && (
          <CeoYearlyComparisonSection refreshKey={refreshKey} />
        )}

        {subTab === 'bookings' && (
          <CeoIndividualResortsSection
            availableYears={availableYears}
            selectedYear={ledgerYear}
            onSelectYear={setLedgerYear}
            quickFilter={ledgerQuickFilter}
            onChangeQuickFilter={setLedgerQuickFilter}
            onOwnerAmountUpdated={handleOwnerAmountUpdated}
          />
        )}
      </div>
    </section>
  );
}
