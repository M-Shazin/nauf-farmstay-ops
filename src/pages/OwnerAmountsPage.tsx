import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useIsDesktop } from '../lib/mediaQuery';
import { fetchBookingById } from '../lib/bookings';
import { fetchDayTypes, fetchSpecialDays } from '../lib/dayTypes';
import { formatAed } from '../lib/format';
import {
  assignPropertyOwner,
  buildOwnerAmountsViewModel,
  createOwner,
  createOwnerTransfer,
  fetchOwnerAmountsDataset,
  releaseOwnerPrepaidDate,
} from '../lib/ownerAmounts';
import { matchesOwnerPropertySearch } from '../lib/ownerPropertySearch';
import { useToast } from '../lib/toast';
import type { UserRole } from '../types/auth';
import type {
  BookingListItem,
  DayTypeRecord,
  SpecialDayRecord,
} from '../types/bookings';
import type {
  CreateOwnerTransferInput,
  OwnerAmountsDataset,
  OwnerRecord,
} from '../types/ownerAmounts';
import { BookingFormSheet } from '../components/BookingFormSheet';
import { ManageOwnersSheet } from '../components/ManageOwnersSheet';
import { PropertyOwnerDetailView } from '../components/PropertyOwnerDetailView';

interface OwnerAmountsPageProps {
  role: UserRole;
}

const EMPTY_DATASET: OwnerAmountsDataset = {
  properties: [],
  owners: [],
  propertyInternals: [],
  nonCancelledBookings: [],
  payouts: [],
  transfers: [],
  prepaidDates: [],
};

export function OwnerAmountsPage({ role }: OwnerAmountsPageProps) {
  const { user } = useAuth();
  const toast = useToast();
  const isDesktop = useIsDesktop();
  const [dataset, setDataset] = useState<OwnerAmountsDataset>(EMPTY_DATASET);
  const [dayTypes, setDayTypes] = useState<DayTypeRecord[]>([]);
  const [specialDays, setSpecialDays] = useState<SpecialDayRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [showManageOwnersSheet, setShowManageOwnersSheet] = useState(false);
  const [editingBooking, setEditingBooking] = useState<BookingListItem | null>(
    null
  );
  const [loadingBookingId, setLoadingBookingId] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (role !== 'ceo') return;
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const [next, nextDayTypes, nextSpecialDays] = await Promise.all([
          fetchOwnerAmountsDataset(),
          fetchDayTypes().catch(() => [] as DayTypeRecord[]),
          fetchSpecialDays().catch(() => [] as SpecialDayRecord[]),
        ]);
        setDataset(next);
        setDayTypes(nextDayTypes);
        setSpecialDays(nextSpecialDays);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load owner payout data.';
        if (silent) {
          toast.warning(message);
        } else {
          setError(message);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [role, toast]
  );

  useEffect(() => {
    if (role === 'ceo') {
      void loadData();
    }
  }, [role, loadData]);

  const viewModel = useMemo(
    () => buildOwnerAmountsViewModel(dataset),
    [dataset]
  );

  const filteredPropertySummaries = useMemo(() => {
    if (!searchQuery.trim()) return viewModel.propertySummaries;
    return viewModel.propertySummaries.filter((summary) =>
      matchesOwnerPropertySearch(
        {
          propertyName: summary.property.name,
          propertyCode: summary.property.property_code,
          ownerName: summary.ownerName,
        },
        searchQuery
      )
    );
  }, [viewModel.propertySummaries, searchQuery]);

  const selectedPropertySummary = useMemo(() => {
    if (!selectedPropertyId) return null;
    return (
      viewModel.propertySummaries.find(
        (s) => s.property.id === selectedPropertyId
      ) ?? null
    );
  }, [selectedPropertyId, viewModel.propertySummaries]);

  // On desktop Master-Detail mode, auto-select a property once loaded
  useEffect(() => {
    if (!isDesktop || loading || viewModel.propertySummaries.length === 0) {
      return;
    }
    const exists = selectedPropertyId
      ? viewModel.propertySummaries.some(
          (s) => s.property.id === selectedPropertyId
        )
      : false;
    if (!exists) {
      const firstPending = viewModel.propertySummaries.find(
        (s) => s.pendingCount > 0
      );
      setSelectedPropertyId(
        (firstPending ?? viewModel.propertySummaries[0]).property.id
      );
    }
  }, [isDesktop, loading, selectedPropertyId, viewModel.propertySummaries]);

  const handleCreateOwner = useCallback(
    async (name: string): Promise<OwnerRecord> => {
      const created = await createOwner(name);
      setDataset((prev) => ({
        ...prev,
        owners: [...prev.owners, created].sort((a, b) =>
          a.name.localeCompare(b.name)
        ),
      }));
      return created;
    },
    []
  );

  const handleAssignOwner = useCallback(
    async (propertyId: string, ownerId: string | null, ownerName: string) => {
      const saved = await assignPropertyOwner(propertyId, ownerId, ownerName);
      setDataset((prev) => {
        const exists = prev.propertyInternals.some(
          (row) => row.property_id === propertyId
        );
        return {
          ...prev,
          propertyInternals: exists
            ? prev.propertyInternals.map((row) =>
                row.property_id === propertyId ? saved : row
              )
            : [...prev.propertyInternals, saved],
        };
      });
    },
    []
  );

  const handleCreateTransfer = useCallback(
    async (input: CreateOwnerTransferInput) => {
      const { transfer, payouts, prepaidDates, matchedPrepaidUpdates } =
        await createOwnerTransfer(input);
      setDataset((prev) => {
        const updatedPayoutsByBooking = new Map(
          prev.payouts.map((p) => [p.booking_id, p])
        );
        for (const payout of payouts) {
          updatedPayoutsByBooking.set(payout.booking_id, payout);
        }

        const matchedMap = new Map(matchedPrepaidUpdates.map((u) => [u.id, u]));
        const nextPrepaidDates = [
          ...prev.prepaidDates.map((item) => {
            const match = matchedMap.get(item.id);
            if (!match) return item;
            return {
              ...item,
              matched_booking_id: match.booking_id,
              matched_booking_code: match.booking_code,
              matched_at: match.matched_at,
            };
          }),
          ...prepaidDates,
        ];

        return {
          ...prev,
          transfers: [transfer, ...prev.transfers],
          payouts: Array.from(updatedPayoutsByBooking.values()),
          prepaidDates: nextPrepaidDates,
        };
      });
    },
    []
  );

  const handleReleasePrepaidDate = useCallback(
    async (prepaidDateId: string) => {
      const released = await releaseOwnerPrepaidDate(prepaidDateId);
      setDataset((prev) => ({
        ...prev,
        prepaidDates: prev.prepaidDates.filter((p) => p.id !== released.id),
      }));
      toast.success(
        `Released ${formatAed(released.allocated_amount)} back to Balance with Owner.`
      );
    },
    [toast]
  );

  const handleOpenBooking = useCallback(
    async (bookingId: string) => {
      setLoadingBookingId(bookingId);
      try {
        const full = await fetchBookingById(bookingId);
        setEditingBooking(full);
      } catch (err) {
        toast.warning(
          err instanceof Error ? err.message : 'Unable to open booking.'
        );
      } finally {
        setLoadingBookingId(null);
      }
    },
    [toast]
  );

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
            Owner Amounts are strictly restricted to CEO accounts.
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      {!isDesktop && selectedPropertySummary && user ? (
        <PropertyOwnerDetailView
          key={selectedPropertySummary.property.id}
          summary={selectedPropertySummary}
          dayTypes={dayTypes}
          specialDays={specialDays}
          loadingBookingId={loadingBookingId}
          onBack={() => setSelectedPropertyId(null)}
          onOpenBooking={handleOpenBooking}
          onCreateTransfer={handleCreateTransfer}
          onReleasePrepaidDate={handleReleasePrepaidDate}
        />
      ) : (
        <section className="pb-4 md:px-6 lg:px-8 md:pt-6 space-y-4 md:space-y-5">
      {/* Top Forest Ink Summary Band */}
      <header
        className="px-4 md:px-6 pt-5 pb-5 space-y-4 md:rounded-[20px] lg:space-y-0 lg:flex lg:items-center lg:justify-between lg:gap-6"
        style={{ backgroundColor: 'var(--color-forest-ink)' }}
      >
        <div className="flex items-center justify-between lg:justify-start gap-3">
          <h1 className="ops-screen-title ops-screen-title--on-forest">
            Owner Amounts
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

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {/* Summary KPI: Total Pending Payments */}
          <div
            className="flex items-center justify-between gap-4 rounded-[20px] border px-4 py-2.5"
            style={{
              backgroundColor: 'rgba(241, 239, 223, 0.08)',
              borderColor: 'rgba(195, 205, 167, 0.25)',
            }}
          >
            <span
              className="text-[13px] font-medium"
              style={{ color: 'var(--color-bone)', opacity: 0.85 }}
            >
              Total Pending Payments
            </span>
            <span
              className="ops-tabular text-[22px] font-medium tracking-[-0.02em]"
              style={{ color: 'var(--color-vivid-lime)' }}
            >
              {loading ? '—' : viewModel.totalPendingPayments}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowManageOwnersSheet(true)}
            disabled={loading}
            className="hidden lg:inline-flex ops-pressable items-center justify-center gap-2 min-h-[46px] rounded-full border px-4 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--color-bone)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-forest-ink)',
            }}
          >
            <Users size={16} strokeWidth={2} aria-hidden="true" />
            Manage Owners
          </button>
        </div>
      </header>

      <div className="px-4 md:px-0 lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start space-y-4 lg:space-y-0">
        {/* Left Master Pane (Full width on <lg, 4-col sticky sidebar on ≥lg) */}
        <div className="space-y-4 lg:col-span-4 lg:sticky lg:top-5 lg:rounded-[20px] lg:border lg:border-[var(--color-moss)] lg:bg-[var(--color-bone)] lg:p-3.5">
        {/* Manage Owners Action Directly Above Search & Property Cards (Mobile & Tablet) */}
        <button
          type="button"
          onClick={() => setShowManageOwnersSheet(true)}
          disabled={loading}
          className="ops-btn-secondary w-full lg:hidden"
        >
          <Users size={16} strokeWidth={2} aria-hidden="true" />
          Manage Owners
        </button>

        {/* Search Properties by Farm Stay Name, Owner Name, or Code */}
        <div className="relative">
          <Search
            size={17}
            strokeWidth={2}
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--color-graphite)' }}
          />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={loading}
            placeholder="Search farm stay, owner, or code..."
            aria-label="Search properties by farm stay name, owner name, or code"
            className="ops-input"
            style={{
              borderRadius: 'var(--radius-search)',
              paddingLeft: '44px',
              paddingRight: searchQuery.length > 0 ? '44px' : '16px',
            }}
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear property search"
              className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--color-bone)',
                color: 'var(--color-graphite)',
              }}
            >
              <X size={15} strokeWidth={2} />
            </button>
          )}
        </div>

        {/* Property Cards List */}
        {loading ? (
          <div className="ops-card py-8 text-center">
            <p
              className="text-[14px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Loading owner amounts...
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
              onClick={() => void loadData()}
              className="ops-btn-secondary w-full"
            >
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : viewModel.propertySummaries.length === 0 ? (
          <div className="ops-card py-8 text-center space-y-1.5">
            <p
              className="text-[15px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              No properties found
            </p>
            <p
              className="text-[13px]"
              style={{ color: 'var(--color-graphite)' }}
            >
              Properties from the catalog will appear here.
            </p>
          </div>
        ) : filteredPropertySummaries.length === 0 ? (
          <div className="ops-card py-8 text-center space-y-3">
            <div className="space-y-1">
              <p
                className="text-[15px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                No matching properties
              </p>
              <p
                className="text-[13px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                No farm stays or owners match “{searchQuery.trim()}”.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="ops-btn-secondary min-h-[40px] px-5 py-2 text-[13px]"
            >
              Clear search
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-3 lg:gap-2 lg:max-h-[calc(100dvh-260px)] lg:overflow-y-auto lg:overscroll-contain lg:pr-0.5">
            {filteredPropertySummaries.map((summary) => {
              const hasPending = summary.pendingCount > 0;
              const isSelected =
                isDesktop && summary.property.id === selectedPropertyId;

              return (
                <button
                  key={summary.property.id}
                  type="button"
                  onClick={() => setSelectedPropertyId(summary.property.id)}
                  aria-current={isSelected ? 'true' : undefined}
                  className="ops-card ops-card--interactive flex w-full items-center justify-between gap-3 text-left cursor-pointer lg:p-3.5"
                  style={
                    isSelected
                      ? {
                          backgroundColor: 'var(--color-sage)',
                          borderColor: 'var(--color-forest-ink)',
                          borderWidth: '2px',
                        }
                      : undefined
                  }
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2
                      className="truncate text-[16px] lg:text-[14.5px] font-semibold leading-snug"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {summary.property.name}
                    </h2>
                    <p
                      className="truncate text-[13px] lg:text-[12px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {summary.ownerName ?? 'No owner assigned'}
                    </p>
                    {summary.unallocatedCredit > 0 && (
                      <div className="pt-0.5">
                        <span className="ops-pill ops-pill--sage ops-tabular text-[11px] py-0.5 px-2">
                          Credit: {formatAed(summary.unallocatedCredit)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`ops-pill ops-tabular ${
                        hasPending ? 'ops-pill--peach' : 'ops-pill--sage'
                      }`}
                    >
                      {summary.pendingCount} Pending
                    </span>
                    <ChevronRight
                      size={18}
                      strokeWidth={1.75}
                      className="lg:hidden"
                      style={{ color: 'var(--color-graphite)' }}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
        </div>

        {/* Right Detail Pane (Desktop Master-Detail ≥1024px) */}
        {isDesktop && (
          <div className="hidden lg:block lg:col-span-8 min-w-0">
            {selectedPropertySummary && user ? (
              <PropertyOwnerDetailView
                key={selectedPropertySummary.property.id}
                summary={selectedPropertySummary}
                dayTypes={dayTypes}
                specialDays={specialDays}
                loadingBookingId={loadingBookingId}
                embedded
                onBack={() => setSelectedPropertyId(null)}
                onOpenBooking={handleOpenBooking}
                onCreateTransfer={handleCreateTransfer}
                onReleasePrepaidDate={handleReleasePrepaidDate}
              />
            ) : !loading && !error ? (
              <div className="ops-card py-16 text-center space-y-1.5">
                <p
                  className="text-[15px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  Select a property
                </p>
                <p
                  className="text-[13px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Choose a farm stay from the list to review pending payouts,
                  completed transfers, and its owner calendar.
                </p>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Manage Owners Sheet */}
      {showManageOwnersSheet && (
        <ManageOwnersSheet
          owners={dataset.owners}
          properties={dataset.properties}
          propertyInternals={dataset.propertyInternals}
          onClose={() => setShowManageOwnersSheet(false)}
          onCreateOwner={handleCreateOwner}
          onAssignOwner={handleAssignOwner}
        />
      )}
    </section>
      )}

      {/* Booking Form Sheet (layered above detail view) */}
      {editingBooking && user && (
        <BookingFormSheet
          initialBooking={editingBooking}
          properties={dataset.properties}
          currentUserId={user.id}
          dayTypes={dayTypes}
          specialDays={specialDays}
          onClose={() => {
            setEditingBooking(null);
            void loadData(true);
          }}
          onBookingSaved={() => {
            void loadData(true);
          }}
          onBookingDeleted={() => {
            setEditingBooking(null);
            void loadData(true);
          }}
        />
      )}
    </>
  );
}
