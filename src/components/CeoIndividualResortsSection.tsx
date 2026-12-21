import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { OpsSelect } from './OpsSelect';
import { BottomSheet } from './ViewportSheet';
import {
  Download,
  LayoutGrid,
  Pencil,
  RefreshCw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import {
  buildCeoBookingsCsv,
  downloadCsvFile,
  fetchCeoBookingProfitRows,
  formatStaysCount,
} from '../lib/analytics';
import { formatAed, formatShortDate } from '../lib/format';
import { upsertOwnerAmount } from '../lib/ownerAmounts';
import { useToast } from '../lib/toast';
import type { CeoBookingProfitRow } from '../types/analytics';

export type LedgerQuickFilter =
  | 'all'
  | 'missing_owner'
  | 'confirmed'
  | 'cancelled';

interface CeoIndividualResortsSectionProps {
  availableYears: number[];
  selectedYear: number | 'all';
  onSelectYear: (year: number | 'all') => void;
  quickFilter: LedgerQuickFilter;
  onChangeQuickFilter: (filter: LedgerQuickFilter) => void;
  onOwnerAmountUpdated?: () => void;
}

function getDayTypePillClass(dayTypeName: string | null): string {
  const lower = (dayTypeName ?? '').toLowerCase();
  if (lower.includes('holiday') || lower.includes('eid')) {
    return 'ops-pill--peach';
  }
  if (lower.includes('working')) {
    return '';
  }
  return 'ops-pill--sky';
}

export function CeoIndividualResortsSection({
  availableYears,
  selectedYear,
  onSelectYear,
  quickFilter,
  onChangeQuickFilter,
  onOwnerAmountUpdated,
}: CeoIndividualResortsSectionProps) {
  const toast = useToast();
  const [rows, setRows] = useState<CeoBookingProfitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('all');
  const [ledgerView, setLedgerView] = useState<'table' | 'cards'>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(min-width: 1024px)').matches
      ? 'table'
      : 'cards'
  );

  // Bottom drawer state for Set / Edit Owner Amount
  const [editingRow, setEditingRow] = useState<CeoBookingProfitRow | null>(
    null
  );
  const [ownerAmountInput, setOwnerAmountInput] = useState('');
  const [savingOwnerAmount, setSavingOwnerAmount] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const loadRows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const yearParam = selectedYear === 'all' ? null : selectedYear;
      const result = await fetchCeoBookingProfitRows(yearParam);
      setRows(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load booking profit ledger.'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const propertyOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const row of rows) {
      if (!row.property_id) continue;
      if (!map.has(row.property_id)) {
        const label = row.property_code
          ? `${row.property_name ?? 'Property'} (${row.property_code})`
          : (row.property_name ?? 'Property');
        map.set(row.property_id, { id: row.property_id, label });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
  }, [rows]);

  // Counts for quick filter badges
  const filterCounts = useMemo(() => {
    let missingOwner = 0;
    let confirmed = 0;
    let cancelled = 0;

    for (const row of rows) {
      if (row.status === 'confirmed') {
        confirmed += 1;
        if (row.owner_amount === null) {
          missingOwner += 1;
        }
      } else if (row.status === 'cancelled') {
        cancelled += 1;
      }
    }

    return {
      all: rows.length,
      missing_owner: missingOwner,
      confirmed,
      cancelled,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return rows.filter((row) => {
      if (
        selectedPropertyId !== 'all' &&
        row.property_id !== selectedPropertyId
      ) {
        return false;
      }

      if (quickFilter === 'missing_owner') {
        if (row.status !== 'confirmed' || row.owner_amount !== null) {
          return false;
        }
      } else if (quickFilter === 'confirmed') {
        if (row.status !== 'confirmed') return false;
      } else if (quickFilter === 'cancelled') {
        if (row.status !== 'cancelled') return false;
      }

      if (q) {
        const haystack = [
          row.booking_code,
          `#${row.booking_code}`,
          row.guest_name,
          row.company_name ?? '',
          row.property_name ?? '',
          row.property_code ?? '',
          row.owner_name ?? '',
          row.phone,
          row.day_type_name ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [rows, selectedPropertyId, quickFilter, searchQuery]);

  const filteredSummary = useMemo(() => {
    let totalProfit = 0;
    let totalCustomer = 0;
    let missingOwner = 0;

    for (const row of filteredRows) {
      if (row.status === 'confirmed') {
        totalCustomer += row.customer_amount;
        if (row.owner_amount === null) {
          missingOwner += 1;
        } else if (row.total_profit !== null) {
          totalProfit += row.total_profit;
        }
      } else if (row.status === 'cancelled' && row.total_profit !== null) {
        totalCustomer += row.total_paid;
        totalProfit += row.total_profit;
      }
    }

    return { totalProfit, totalCustomer, missingOwner };
  }, [filteredRows]);

  function handleExportCsv() {
    if (filteredRows.length === 0) {
      toast.warning('No bookings in the current view to export.');
      return;
    }
    const csv = buildCeoBookingsCsv(filteredRows);
    const yearTag = selectedYear === 'all' ? 'all-years' : String(selectedYear);
    const filename = `farmstay-profit-ledger-${yearTag}.csv`;
    downloadCsvFile(filename, csv);
    toast.success(`Exported ${filteredRows.length} bookings to CSV.`);
  }

  function openOwnerAmountDrawer(row: CeoBookingProfitRow) {
    setEditingRow(row);
    setOwnerAmountInput(
      row.owner_amount !== null ? String(row.owner_amount) : ''
    );
    setDrawerError(null);
  }

  function closeOwnerAmountDrawer() {
    if (savingOwnerAmount) return;
    setEditingRow(null);
    setOwnerAmountInput('');
    setDrawerError(null);
  }

  async function handleSaveOwnerAmount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingRow) return;

    const trimmed = ownerAmountInput.trim();
    if (!trimmed) {
      setDrawerError('Enter an owner amount (0 or greater).');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDrawerError('Enter a valid owner amount of 0 or greater.');
      return;
    }

    setSavingOwnerAmount(true);
    setDrawerError(null);

    try {
      await upsertOwnerAmount(editingRow.id, parsed);
      const savedCode = editingRow.booking_code;
      setEditingRow(null);
      setOwnerAmountInput('');
      await loadRows();
      onOwnerAmountUpdated?.();
      toast.success(`Saved owner amount for #${savedCode}.`);
    } catch (err) {
      setDrawerError(
        err instanceof Error ? err.message : 'Failed to save owner amount.'
      );
    } finally {
      setSavingOwnerAmount(false);
    }
  }

  const parsedDraftOwnerAmount = Number(ownerAmountInput);
  const hasValidDraftAmount =
    ownerAmountInput.trim() !== '' &&
    Number.isFinite(parsedDraftOwnerAmount) &&
    parsedDraftOwnerAmount >= 0;
  const effectiveDraftRevenue = editingRow
    ? editingRow.status === 'cancelled'
      ? editingRow.total_paid
      : editingRow.customer_amount
    : 0;
  const previewTotalProfit =
    editingRow && hasValidDraftAmount
      ? effectiveDraftRevenue -
        parsedDraftOwnerAmount -
        editingRow.extra_expense
      : null;

  return (
    <div className="space-y-4">
      {/* Year Selector Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Filter ledger by year"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedYear === 'all'}
          onClick={() => onSelectYear('all')}
          className="shrink-0 rounded-full border px-4 py-2 text-[13px] font-semibold cursor-pointer"
          style={{
            borderRadius: 'var(--radius-pill)',
            backgroundColor:
              selectedYear === 'all'
                ? 'var(--color-forest-ink)'
                : 'var(--color-white)',
            borderColor:
              selectedYear === 'all'
                ? 'var(--color-forest-ink)'
                : 'var(--color-moss)',
            color:
              selectedYear === 'all'
                ? 'var(--color-bone)'
                : 'var(--color-charcoal)',
          }}
        >
          All
        </button>

        {availableYears.map((year) => {
          const isActive = selectedYear === year;
          return (
            <button
              key={year}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectYear(year)}
              className="ops-tabular shrink-0 rounded-full border px-4 py-2 text-[13px] font-semibold cursor-pointer"
              style={{
                borderRadius: 'var(--radius-pill)',
                backgroundColor: isActive
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-white)',
                borderColor: isActive
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-moss)',
                color: isActive ? 'var(--color-bone)' : 'var(--color-charcoal)',
              }}
            >
              {year}
            </button>
          );
        })}
      </div>

      {/* Search, Property Filter, Quick Filters & CSV Export */}
      <div className="ops-card space-y-3 md:bg-[var(--color-bone)]">
        <div className="space-y-3 md:space-y-0 md:flex md:items-center md:gap-2.5">
          <div className="relative md:flex-1">
            <Search
              size={17}
              strokeWidth={1.75}
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--color-graphite)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search #code, guest, resort, owner..."
              className="ops-input pl-10"
              style={{ borderRadius: 'var(--radius-search)' }}
              aria-label="Search bookings ledger"
            />
          </div>

          <div className="flex items-center gap-2 md:shrink-0">
            <OpsSelect
              value={selectedPropertyId}
              onChange={setSelectedPropertyId}
              className="flex-1 min-w-0 md:w-[220px] md:flex-none"
              ariaLabel="Filter by property"
              options={[
                { value: 'all', label: 'All Resorts' },
                ...propertyOptions.map((prop) => ({
                  value: prop.id,
                  label: prop.label,
                })),
              ]}
            />

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={loading || filteredRows.length === 0}
              className="ops-btn-secondary shrink-0 px-4 text-[13px]"
            >
              <Download size={15} strokeWidth={2} aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Quick Filter Pills + View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'all', label: 'All', count: filterCounts.all },
              {
                id: 'missing_owner',
                label: 'Missing Owner Amount',
                count: filterCounts.missing_owner,
              },
              {
                id: 'confirmed',
                label: 'Confirmed',
                count: filterCounts.confirmed,
              },
              {
                id: 'cancelled',
                label: 'Cancelled',
                count: filterCounts.cancelled,
              },
            ] as const
          ).map((pill) => {
            const active = quickFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => onChangeQuickFilter(pill.id)}
                className="ops-tabular shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                style={{
                  borderRadius: 'var(--radius-pill)',
                  backgroundColor: active
                    ? 'var(--color-forest-ink)'
                    : 'var(--color-bone)',
                  borderColor: active
                    ? 'var(--color-forest-ink)'
                    : 'var(--color-moss)',
                  color: active ? 'var(--color-bone)' : 'var(--color-charcoal)',
                }}
              >
                <span>{pill.label}</span>
                <span
                  style={{
                    color: active
                      ? 'var(--color-vivid-lime)'
                      : 'var(--color-graphite)',
                  }}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
          </div>

          <div
            className="hidden md:inline-flex items-center rounded-full border p-0.5 shrink-0"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
            }}
            role="group"
            aria-label="Profit log view"
          >
            {(
              [
                { id: 'table', label: 'Table', Icon: Table2 },
                { id: 'cards', label: 'Cards', Icon: LayoutGrid },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = ledgerView === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLedgerView(id)}
                  aria-pressed={active}
                  className="inline-flex items-center gap-1.5 rounded-full border-0 px-3 py-1 text-[12px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'var(--color-forest-ink)'
                      : 'transparent',
                    color: active ? 'var(--color-bone)' : 'var(--color-graphite)',
                  }}
                >
                  <Icon
                    size={13}
                    strokeWidth={2}
                    style={{
                      color: active
                        ? 'var(--color-vivid-lime)'
                        : 'var(--color-graphite)',
                    }}
                    aria-hidden="true"
                  />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Filtered Ledger Summary Strip */}
      {!loading && !error && (
        <div
          className="flex items-center justify-between gap-2 rounded-[16px] border px-4 py-2.5 text-[12px]"
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
          }}
        >
          <span
            className="ops-tabular font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            {filteredRows.length}{' '}
            {filteredRows.length === 1 ? 'booking' : 'bookings'}
            {filteredSummary.missingOwner > 0
              ? ` · ${filteredSummary.missingOwner} missing owner`
              : ''}
          </span>
          <span
            className="ops-tabular font-semibold"
            style={{
              color:
                filteredSummary.totalProfit >= 0
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-deep-rust)',
            }}
          >
            Profit: {formatAed(filteredSummary.totalProfit)}
          </span>
        </div>
      )}

      {/* Ledger List */}
      {loading ? (
        <div className="ops-card py-10 text-center">
          <p
            className="text-[14px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Loading profit ledger...
          </p>
        </div>
      ) : error ? (
        <div className="ops-card space-y-3">
          <div
            role="alert"
            className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--color-terracotta)',
              color: 'var(--color-deep-rust)',
            }}
          >
            {error}
          </div>
          <button
            type="button"
            onClick={() => void loadRows()}
            className="ops-btn-secondary w-full"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="ops-card py-8 text-center space-y-2">
          <p
            className="text-[15px] font-semibold"
            style={{ color: 'var(--color-charcoal)' }}
          >
            No matching bookings
          </p>
          <p
            className="text-[13px]"
            style={{ color: 'var(--color-graphite)' }}
          >
            Try adjusting your year, resort, or quick filter pills.
          </p>
        </div>
      ) : ledgerView === 'table' ? (
        <div className="ops-table-wrap">
          <div className="overflow-x-auto">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Property &amp; Owner</th>
                  <th>Guest</th>
                  <th className="text-right">Stays</th>
                  <th className="text-right">Final / Retained</th>
                  <th className="text-right">Paid / Bal</th>
                  <th className="text-right">Expense</th>
                  <th className="text-right">Owner Amt</th>
                  <th className="text-right">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const isCancelled = row.status === 'cancelled';
                  const isPending = row.status === 'pending';
                  const dayTypePillClass = getDayTypePillClass(row.day_type_name);
                  const profitPillClass = isCancelled
                    ? row.total_profit === null
                      ? ''
                      : row.total_profit >= 0
                        ? 'ops-pill--sage'
                        : 'ops-pill--terracotta'
                    : row.total_profit === null
                      ? 'ops-pill--peach'
                      : row.total_profit >= 0
                        ? 'ops-pill--sage'
                        : 'ops-pill--terracotta';

                  return (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="ops-pill ops-tabular"
                              style={{
                                backgroundColor: 'var(--color-bone)',
                                color: 'var(--color-charcoal)',
                                border: '1px solid var(--color-moss)',
                              }}
                            >
                              #{row.booking_code}
                            </span>
                            {isCancelled ? (
                              <span className="ops-pill ops-pill--terracotta text-[11px] py-0.5 px-2">
                                Cancelled
                              </span>
                            ) : isPending ? (
                              <span className="ops-pill ops-pill--pending text-[11px] py-0.5 px-2">
                                Pending
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="ops-tabular text-[12px]"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              {formatShortDate(row.check_in_date)}
                            </span>
                            {row.day_type_name && (
                              <span
                                className={`ops-pill ${dayTypePillClass} text-[10.5px] py-0.5 px-2`}
                                style={
                                  dayTypePillClass
                                    ? undefined
                                    : {
                                        backgroundColor: 'var(--color-bone)',
                                        color: 'var(--color-graphite)',
                                        border: '1px solid var(--color-moss)',
                                      }
                                }
                              >
                                {row.day_type_name}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <div
                          className="font-semibold text-[13px] leading-snug"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {row.property_name ?? 'Unassigned Property'}
                          {row.property_code ? ` (${row.property_code})` : ''}
                        </div>
                        <div
                          className="text-[11.5px]"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          {row.owner_name ?? 'Unassigned'}
                        </div>
                      </td>

                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="font-medium text-[13px]"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {row.guest_name}
                          </span>
                          {row.company_name && (
                            <span className="ops-pill ops-pill--sky text-[10.5px] py-0.5 px-2">
                              {row.company_name}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="ops-tabular whitespace-nowrap text-right font-medium">
                        {formatStaysCount(row.num_days)}
                      </td>

                      <td className="ops-tabular whitespace-nowrap text-right">
                        <div className="font-semibold">
                          {formatAed(
                            isCancelled ? row.total_paid : row.customer_amount
                          )}
                        </div>
                        {isCancelled && row.customer_amount !== row.total_paid && (
                          <div
                            className="text-[11px]"
                            style={{ color: 'var(--color-graphite)' }}
                          >
                            Orig: {formatAed(row.customer_amount)}
                          </div>
                        )}
                      </td>

                      <td className="ops-tabular whitespace-nowrap text-right">
                        <div className="font-medium">
                          {formatAed(row.total_paid)}
                        </div>
                        {!isCancelled && row.pending_balance > 0 && (
                          <div
                            className="text-[11px] font-medium"
                            style={{ color: 'var(--color-deep-rust)' }}
                          >
                            Bal: {formatAed(row.pending_balance)}
                          </div>
                        )}
                      </td>

                      <td className="ops-tabular whitespace-nowrap text-right">
                        <div>{formatAed(row.extra_expense)}</div>
                        {row.extra_expense_description && (
                          <div
                            className="max-w-[140px] truncate text-[11px] ml-auto"
                            style={{ color: 'var(--color-graphite)' }}
                            title={row.extra_expense_description}
                          >
                            {row.extra_expense_description}
                          </div>
                        )}
                      </td>

                      <td className="ops-tabular whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {row.owner_amount !== null ? (
                            <span className="font-semibold">
                              {formatAed(row.owner_amount)}
                            </span>
                          ) : isCancelled ? (
                            <span
                              className="text-[12px]"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              AED 0
                            </span>
                          ) : (
                            <span className="ops-pill ops-pill--peach text-[11px] py-0.5 px-2">
                              Missing
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => openOwnerAmountDrawer(row)}
                            className="ops-pressable inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                            style={{
                              borderRadius: 'var(--radius-pill)',
                              backgroundColor:
                                !isCancelled && row.owner_amount === null
                                  ? 'var(--color-peach)'
                                  : 'var(--color-bone)',
                              borderColor: 'var(--color-moss)',
                              color: 'var(--color-charcoal)',
                            }}
                          >
                            <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                            {row.owner_amount === null ? 'Set' : 'Edit'}
                          </button>
                        </div>
                      </td>

                      <td className="ops-tabular whitespace-nowrap text-right">
                        <span
                          className={`ops-pill ops-tabular ${profitPillClass}`}
                          style={
                            profitPillClass
                              ? undefined
                              : {
                                  backgroundColor: 'var(--color-bone)',
                                  color: 'var(--color-graphite)',
                                }
                          }
                        >
                          {isCancelled
                            ? row.total_profit === null
                              ? '—'
                              : formatAed(row.total_profit)
                            : row.total_profit === null
                              ? 'Needs Owner Amt'
                              : formatAed(row.total_profit)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredRows.map((row) => {
            const isCancelled = row.status === 'cancelled';
            const isPending = row.status === 'pending';
            const dayTypePillClass = getDayTypePillClass(row.day_type_name);

            return (
              <article key={row.id} className="ops-card space-y-3">
                {/* Top Row: #Code, Check-in, Day Type & Status */}
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="ops-pill ops-tabular"
                      style={{
                        backgroundColor: 'var(--color-bone)',
                        color: 'var(--color-charcoal)',
                      }}
                    >
                      #{row.booking_code}
                    </span>
                    <span
                      className="ops-tabular text-[12px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {formatShortDate(row.check_in_date)}
                    </span>
                    {row.day_type_name && (
                      <span
                        className={`ops-pill ${dayTypePillClass}`}
                        style={
                          dayTypePillClass
                            ? undefined
                            : {
                                backgroundColor: 'var(--color-bone)',
                                color: 'var(--color-graphite)',
                                border: '1px solid var(--color-moss)',
                              }
                        }
                      >
                        {row.day_type_name}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isCancelled ? (
                      <span className="ops-pill ops-pill--terracotta">
                        Cancelled
                      </span>
                    ) : isPending ? (
                      <span className="ops-pill ops-pill--pending">Pending</span>
                    ) : (
                      <span className="ops-pill ops-pill--sage">Confirmed</span>
                    )}
                  </div>
                </div>

                {/* Property, Owner & Guest */}
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3
                      className="text-[15px] font-semibold leading-snug"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {row.property_name ?? 'Unassigned Property'}
                      {row.property_code ? ` (${row.property_code})` : ''}
                    </h3>
                    <span
                      className="ops-tabular shrink-0 text-[12px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {formatStaysCount(row.num_days)}{' '}
                      {row.num_days === 0.5
                        ? 'day (Half)'
                        : row.num_days === 1
                          ? 'day'
                          : 'days'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                    <span
                      className="font-medium"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {row.guest_name}
                    </span>
                    {row.company_name && (
                      <span className="ops-pill ops-pill--sky">
                        {row.company_name}
                      </span>
                    )}
                    <span style={{ color: 'var(--color-graphite)' }}>
                      · Owner: {row.owner_name ?? 'Unassigned'}
                    </span>
                  </div>
                </div>

                {/* Financial Grid */}
                <div
                  className="grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-2.5 text-[12px]"
                  style={{ borderColor: 'var(--color-moss)' }}
                >
                  <div>
                    <div style={{ color: 'var(--color-graphite)' }}>
                      {isCancelled ? 'Retained Amount' : 'Final Amount'}
                    </div>
                    <div
                      className="ops-tabular font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {formatAed(
                        isCancelled ? row.total_paid : row.customer_amount
                      )}
                    </div>
                    {isCancelled && row.customer_amount !== row.total_paid && (
                      <div
                        className="ops-tabular text-[11px]"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        Orig: {formatAed(row.customer_amount)}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ color: 'var(--color-graphite)' }}>
                      Advance / Paid
                    </div>
                    <div
                      className="ops-tabular font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {formatAed(row.advance_paid)} / {formatAed(row.total_paid)}
                    </div>
                    {!isCancelled && row.pending_balance > 0 && (
                      <div
                        className="ops-tabular text-[11px] font-medium"
                        style={{ color: 'var(--color-deep-rust)' }}
                      >
                        Bal: {formatAed(row.pending_balance)}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ color: 'var(--color-graphite)' }}>
                      Extra Expense
                    </div>
                    <div
                      className="ops-tabular font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {formatAed(row.extra_expense)}
                    </div>
                    {row.extra_expense_description && (
                      <div
                        className="truncate text-[11px]"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {row.extra_expense_description}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ color: 'var(--color-graphite)' }}>
                      Owner Amount
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {row.owner_amount !== null ? (
                        <span
                          className="ops-tabular font-semibold"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {formatAed(row.owner_amount)}
                        </span>
                      ) : isCancelled ? (
                        <span
                          className="ops-pill ops-tabular"
                          style={{
                            backgroundColor: 'var(--color-bone)',
                            color: 'var(--color-graphite)',
                            border: '1px solid var(--color-moss)',
                          }}
                        >
                          AED 0 (None)
                        </span>
                      ) : (
                        <span className="ops-pill ops-pill--peach">Missing</span>
                      )}

                      <button
                        type="button"
                        onClick={() => openOwnerAmountDrawer(row)}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer"
                        style={{
                          borderRadius: 'var(--radius-pill)',
                          backgroundColor:
                            !isCancelled && row.owner_amount === null
                              ? 'var(--color-peach)'
                              : 'var(--color-bone)',
                          borderColor: 'var(--color-moss)',
                          color: 'var(--color-charcoal)',
                        }}
                      >
                        <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                        {row.owner_amount === null ? 'Set' : 'Edit'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Total Profit Row */}
                <div
                  className="flex items-center justify-between gap-2 rounded-[14px] px-3 py-2"
                  style={{
                    backgroundColor: isCancelled
                      ? row.total_profit === null
                        ? 'var(--color-bone)'
                        : row.total_profit >= 0
                          ? 'var(--color-sage)'
                          : 'var(--color-terracotta)'
                      : row.total_profit === null
                        ? 'var(--color-peach)'
                        : 'var(--color-sage)',
                  }}
                >
                  <span
                    className="text-[12px] font-semibold"
                    style={{
                      color: isCancelled
                        ? row.total_profit === null
                          ? 'var(--color-graphite)'
                          : row.total_profit >= 0
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-deep-rust)'
                        : row.total_profit === null
                          ? 'var(--color-charcoal)'
                          : 'var(--color-forest-ink)',
                    }}
                  >
                    {isCancelled
                      ? 'Cancellation Profit (Retained − Owner − Expense)'
                      : 'Total Profit (Final − Owner − Expense)'}
                  </span>

                  <span
                    className="ops-tabular text-[14px] font-semibold"
                    style={{
                      color: isCancelled
                        ? row.total_profit === null
                          ? 'var(--color-graphite)'
                          : row.total_profit >= 0
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-deep-rust)'
                        : row.total_profit === null
                          ? 'var(--color-charcoal)'
                          : row.total_profit >= 0
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-deep-rust)',
                    }}
                  >
                    {isCancelled
                      ? row.total_profit === null
                        ? '— (No Income)'
                        : formatAed(row.total_profit)
                      : row.total_profit === null
                        ? 'Needs Owner Amount'
                        : formatAed(row.total_profit)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Set / Edit Owner Amount Bottom Drawer */}
      {editingRow && (
        <BottomSheet
          zIndex={50}
          onBackdropClick={closeOwnerAmountDrawer}
          sheetBackgroundColor="var(--color-white)"
        >
          {({ isKeyboardOpen, isDesktop }) => (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-owner-amount-title"
              className={`${
                isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
              } pointer-events-auto w-full max-w-[430px] md:max-w-[480px] max-h-full overflow-y-auto overscroll-contain rounded-t-[20px] md:rounded-[20px] border-t md:border px-4 md:px-6 pt-4 md:pt-5 space-y-4`}
              style={{
                backgroundColor: 'var(--color-white)',
                borderColor: 'var(--color-moss)',
                boxShadow: 'none',
                paddingBottom: isDesktop
                  ? '24px'
                  : isKeyboardOpen
                    ? '12px'
                    : 'max(24px, var(--safe-bottom))',
              }}
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="edit-owner-amount-title"
                  className="text-[17px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  {editingRow.owner_amount === null
                    ? 'Set Owner Amount'
                    : 'Edit Owner Amount'}
                </h2>
                <p
                  className="ops-tabular mt-0.5 text-[12px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  #{editingRow.booking_code} · {editingRow.guest_name} ·{' '}
                  {editingRow.property_name ?? 'Property'}
                </p>
              </div>

              <button
                type="button"
                onClick={closeOwnerAmountDrawer}
                aria-label="Close drawer"
                className="flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  borderColor: 'var(--color-moss)',
                  color: 'var(--color-charcoal)',
                }}
              >
                <X size={16} strokeWidth={2} />
              </button>
            </div>

            <div
              className="grid grid-cols-2 gap-2 rounded-[16px] border p-3 text-[12px]"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
              }}
            >
              <div>
                <div style={{ color: 'var(--color-graphite)' }}>
                  {editingRow.status === 'cancelled'
                    ? 'Retained Amount'
                    : 'Final Amount'}
                </div>
                <div
                  className="ops-tabular font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  {formatAed(
                    editingRow.status === 'cancelled'
                      ? editingRow.total_paid
                      : editingRow.customer_amount
                  )}
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--color-graphite)' }}>
                  Extra Expense
                </div>
                <div
                  className="ops-tabular font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  {formatAed(editingRow.extra_expense)}
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveOwnerAmount} className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="ledger-owner-amount-input"
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Owner Amount (AED)
                </label>
                <input
                  id="ledger-owner-amount-input"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={ownerAmountInput}
                  onChange={(e) => {
                    setOwnerAmountInput(e.target.value);
                    setDrawerError(null);
                  }}
                  placeholder="Enter owner payout amount"
                  className="ops-input ops-tabular"
                  autoFocus
                />
              </div>

              {previewTotalProfit !== null && (
                <div
                  className="flex items-center justify-between rounded-[14px] px-3 py-2 text-[13px]"
                  style={{
                    backgroundColor:
                      previewTotalProfit >= 0
                        ? 'var(--color-sage)'
                        : 'var(--color-terracotta)',
                    color:
                      previewTotalProfit >= 0
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-deep-rust)',
                  }}
                >
                  <span className="font-medium">Preview Total Profit</span>
                  <span className="ops-tabular font-semibold">
                    {formatAed(previewTotalProfit)}
                  </span>
                </div>
              )}

              {drawerError && (
                <div
                  role="alert"
                  className="rounded-[14px] px-3 py-2 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  {drawerError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeOwnerAmountDrawer}
                  disabled={savingOwnerAmount}
                  className="ops-btn-secondary w-full"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingOwnerAmount}
                  className="ops-btn-primary w-full"
                >
                  {savingOwnerAmount ? 'Saving...' : 'Save Amount'}
                </button>
              </div>
            </form>
            </div>
          )}
        </BottomSheet>
      )}
    </div>
  );
}
