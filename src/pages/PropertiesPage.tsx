import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { PropertyFormSheet } from '../components/PropertyFormSheet';
import {
  countPropertyBookings,
  deleteProperty,
  fetchAllProperties,
  fetchLocations,
  togglePropertyActive,
} from '../lib/properties';
import { useToast } from '../lib/toast';
import type { LocationOption, PropertyRecord } from '../types/properties';

type StatusFilter = 'all' | 'live' | 'draft';

export function PropertiesPage() {
  const toast = useToast();
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingProperty, setEditingProperty] =
    useState<PropertyRecord | null>(null);

  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<PropertyRecord | null>(null);
  const [deleteBookingCount, setDeleteBookingCount] = useState<number | null>(
    null
  );
  const [checkingDelete, setCheckingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [propsList, locsList] = await Promise.all([
        fetchAllProperties(),
        fetchLocations(),
      ]);
      setProperties(propsList);
      setLocations(locsList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load properties.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const locationMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const loc of locations) {
      map.set(loc.id, loc.name);
    }
    return map;
  }, [locations]);

  const counts = useMemo(() => {
    let live = 0;
    let draft = 0;
    for (const prop of properties) {
      if (prop.is_active) live += 1;
      else draft += 1;
    }
    return { all: properties.length, live, draft };
  }, [properties]);

  const filteredProperties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return properties.filter((prop) => {
      if (statusFilter === 'live' && !prop.is_active) return false;
      if (statusFilter === 'draft' && prop.is_active) return false;
      if (!q) return true;
      return (
        prop.name.toLowerCase().includes(q) ||
        prop.slug.toLowerCase().includes(q) ||
        (prop.property_code ?? '').toLowerCase().includes(q) ||
        (prop.location_id
          ? (locationMap.get(prop.location_id) ?? '').toLowerCase().includes(q)
          : false)
      );
    });
  }, [properties, searchQuery, statusFilter, locationMap]);

  function openAddSheet() {
    setEditingProperty(null);
    setFormOpen(true);
  }

  function openEditSheet(prop: PropertyRecord) {
    setEditingProperty(prop);
    setFormOpen(true);
  }

  function handleSaved(saved: PropertyRecord, isNew: boolean) {
    setProperties((prev) => {
      const next = isNew
        ? [...prev, saved]
        : prev.map((item) => (item.id === saved.id ? saved : item));
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
    setFormOpen(false);
    setEditingProperty(null);
    toast.success(
      isNew
        ? `"${saved.name}" created as ${saved.is_active ? 'Live' : 'Draft'}.`
        : `"${saved.name}" updated.`
    );
  }

  async function handleToggleActive(prop: PropertyRecord) {
    setTogglingId(prop.id);
    try {
      const updated = await togglePropertyActive(prop.id, !prop.is_active);
      setProperties((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success(
        updated.is_active
          ? `"${updated.name}" is now Live on the public website.`
          : `"${updated.name}" moved to Draft.`
      );
    } catch (err) {
      toast.warning(
        err instanceof Error ? err.message : 'Failed to update visibility.'
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleRequestDelete(prop: PropertyRecord) {
    setDeleteTarget(prop);
    setDeleteBookingCount(null);
    setCheckingDelete(true);
    try {
      const count = await countPropertyBookings(prop.id);
      setDeleteBookingCount(count);
    } catch {
      setDeleteBookingCount(0);
    } finally {
      setCheckingDelete(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteProperty(deleteTarget.id);
      setProperties((prev) =>
        prev.filter((item) => item.id !== deleteTarget.id)
      );
      toast.success(`"${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      setDeleteBookingCount(null);
    } catch (err) {
      toast.warning(
        err instanceof Error ? err.message : 'Failed to delete property.'
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="px-4 md:px-6 lg:px-8 pt-5 md:pt-6 pb-4 space-y-3.5 md:space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="ops-screen-title">Properties</h1>
          <p
            className="mt-0.5 text-[13px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Synced with the public website
          </p>
        </div>

        <button
          type="button"
          onClick={openAddSheet}
          className="ops-btn-primary px-4 md:px-5 py-2.5 min-h-[44px] text-[14px]"
        >
          <Plus
            size={18}
            strokeWidth={2.2}
            style={{ color: 'var(--color-vivid-lime)' }}
            aria-hidden="true"
          />
          Add Property
        </button>
      </header>

      {/* Search Bar & Filter Pills Toolbar */}
      <div className="space-y-3 md:space-y-0 md:flex md:items-center md:justify-between md:gap-3 md:rounded-[20px] md:border md:border-[var(--color-moss)] md:bg-[var(--color-bone)] md:p-3">
        <div className="relative md:flex-1 md:max-w-[440px]">
          <Search
            size={17}
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--color-graphite)' }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, code, or location..."
            className="ops-input pl-11"
            style={{ borderRadius: '33px' }}
          />
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'live', label: `Live (${counts.live})` },
              { id: 'draft', label: `Draft (${counts.draft})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className="ops-pill h-9 cursor-pointer border px-3.5 text-[12px] font-semibold"
                style={{
                  backgroundColor: active
                    ? 'var(--color-forest-ink)'
                    : 'var(--color-white)',
                  color: active
                    ? 'var(--color-vivid-lime)'
                    : 'var(--color-charcoal)',
                  borderColor: active
                    ? 'var(--color-forest-ink)'
                    : 'var(--color-moss)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4"
          role="status"
          aria-label="Loading properties"
        >
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="ops-card space-y-3" aria-hidden="true">
              <div className="flex items-start gap-3">
                <span className="ops-skeleton h-16 w-16 shrink-0 rounded-[14px]" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <span className="ops-skeleton block h-4 w-36" />
                  <span className="ops-skeleton block h-3 w-24" />
                  <span className="ops-skeleton block h-3 w-44" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-[20px] p-4 space-y-3"
          style={{
            backgroundColor: 'var(--color-terracotta)',
            color: 'var(--color-deep-rust)',
          }}
        >
          <p className="text-[13px] font-medium">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="ops-btn-secondary h-9 px-4 text-[13px]"
          >
            Retry
          </button>
        </div>
      ) : filteredProperties.length === 0 ? (
        <div className="ops-card py-10 text-center space-y-2">
          <Building2
            size={28}
            className="mx-auto"
            style={{ color: 'var(--color-graphite)' }}
          />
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
            {searchQuery || statusFilter !== 'all'
              ? 'Try adjusting your search or filter.'
              : 'Tap "+ Add Property" to create your first listing.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4">
          {filteredProperties.map((prop) => {
            const coverImage = prop.images[0] ?? null;
            const locationName = prop.location_id
              ? locationMap.get(prop.location_id)
              : null;

            return (
              <article
                key={prop.id}
                className="ops-card flex flex-col justify-between gap-3"
                style={{ borderColor: 'var(--color-moss)' }}
              >
                {/* Top Row: Thumbnail + Info */}
                <div className="flex gap-3">
                  <div
                    className="h-20 w-24 shrink-0 overflow-hidden rounded-[14px] border"
                    style={{
                      borderColor: 'var(--color-moss)',
                      backgroundColor: 'var(--color-bone)',
                    }}
                  >
                    {coverImage ? (
                      <img
                        src={coverImage}
                        alt={prop.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Building2
                          size={22}
                          style={{ color: 'var(--color-graphite)', opacity: 0.5 }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h2
                        className="truncate text-[16px] font-semibold leading-snug"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {prop.name}
                      </h2>

                      <button
                        type="button"
                        disabled={togglingId === prop.id}
                        onClick={() => void handleToggleActive(prop)}
                        className={`ops-pill shrink-0 cursor-pointer border-0 ${
                          prop.is_active
                            ? 'ops-pill--sage'
                            : 'ops-pill--peach'
                        }`}
                      >
                        {togglingId === prop.id
                          ? '...'
                          : prop.is_active
                            ? 'Live'
                            : 'Draft'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {prop.property_code && (
                        <span
                          className="ops-pill ops-tabular"
                          style={{
                            backgroundColor: 'var(--color-bone)',
                            color: 'var(--color-charcoal)',
                            border: '1px solid var(--color-moss)',
                          }}
                        >
                          {prop.property_code}
                        </span>
                      )}
                      {prop.is_featured && (
                        <span className="ops-pill ops-pill--sky flex items-center gap-1">
                          <Star size={10} fill="currentColor" />
                          Featured
                        </span>
                      )}
                      {locationName && (
                        <span
                          className="text-[12px] font-medium"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          {locationName}
                        </span>
                      )}
                    </div>

                    <p
                      className="flex items-center gap-1.5 text-[12px] font-medium ops-tabular"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      <Users size={13} />
                      <span>
                        {prop.min_guests ?? 1}–{prop.max_guests ?? 10} guests
                      </span>
                      <span aria-hidden="true">•</span>
                      <span>{prop.bedrooms ?? 0} BR</span>
                      <span aria-hidden="true">•</span>
                      <span>{prop.bathrooms ?? 0} BA</span>
                    </p>
                  </div>
                </div>

                {/* Bottom Actions */}
                <div
                  className="flex items-center justify-between gap-2 border-t pt-2.5"
                  style={{ borderColor: 'var(--color-moss)' }}
                >
                  <span
                    className="truncate text-[12px]"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    /{prop.slug}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditSheet(prop)}
                      className="ops-btn-secondary flex h-9 items-center gap-1.5 px-3.5 text-[12px]"
                    >
                      <Pencil size={13} />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRequestDelete(prop)}
                      aria-label={`Delete ${prop.name}`}
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-0"
                      style={{
                        backgroundColor: 'var(--color-terracotta)',
                        color: 'var(--color-deep-rust)',
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Property Full-Screen Sheet */}
      <PropertyFormSheet
        open={formOpen}
        property={editingProperty}
        locations={locations}
        onClose={() => {
          setFormOpen(false);
          setEditingProperty(null);
        }}
        onSaved={handleSaved}
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center"
          style={{ backgroundColor: 'rgba(33, 37, 41, 0.45)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Property"
        >
          <div className="ops-card w-full max-w-[400px] space-y-4">
            <div className="space-y-1">
              <h3 className="ops-screen-title text-[24px]">
                Delete Property?
              </h3>
              <p
                className="text-[14px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                Are you sure you want to permanently delete{' '}
                <strong style={{ color: 'var(--color-charcoal)' }}>
                  {deleteTarget.name}
                </strong>
                ? This will also remove it from the public website.
              </p>
            </div>

            {checkingDelete ? (
              <p
                className="text-[13px] font-medium"
                style={{ color: 'var(--color-graphite)' }}
              >
                Checking linked bookings...
              </p>
            ) : deleteBookingCount !== null && deleteBookingCount > 0 ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[14px] p-3 text-[13px] font-medium"
                style={{
                  backgroundColor: 'var(--color-terracotta)',
                  color: 'var(--color-deep-rust)',
                }}
              >
                <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">
                    {deleteBookingCount}{' '}
                    {deleteBookingCount === 1 ? 'booking is' : 'bookings are'}{' '}
                    linked to this property.
                  </p>
                  <p className="mt-0.5 opacity-90">
                    Those bookings will be kept, and their property will be
                    cleared and shown as &ldquo;Deleted Property&rdquo;.
                  </p>
                </div>
              </div>
            ) : null}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteBookingCount(null);
                }}
                className="ops-btn-secondary flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={checkingDelete || deleting}
                onClick={() => void handleConfirmDelete()}
                className="h-12 flex-1 cursor-pointer rounded-full border-0 text-[14px] font-semibold disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--color-deep-rust)',
                  color: 'var(--color-white)',
                }}
              >
                {deleting ? 'Deleting...' : 'Delete Property'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
