import { useMemo, useState, type FormEvent } from 'react';
import { Check, Plus, Search, Users, X } from 'lucide-react';
import { matchesOwnerPropertySearch } from '../lib/ownerPropertySearch';
import { OpsSelect } from './OpsSelect';
import { FullScreenSheet } from './ViewportSheet';
import type { PropertyOption } from '../types/bookings';
import type {
  OwnerRecord,
  PropertyInternalOwnerRecord,
} from '../types/ownerAmounts';

const NEW_OWNER_OPTION_VALUE = '__create_new__';

interface ManageOwnersSheetProps {
  owners: OwnerRecord[];
  properties: PropertyOption[];
  propertyInternals: PropertyInternalOwnerRecord[];
  onClose: () => void;
  onCreateOwner: (name: string) => Promise<OwnerRecord>;
  onAssignOwner: (
    propertyId: string,
    ownerId: string | null,
    ownerName: string
  ) => Promise<void>;
}

export function ManageOwnersSheet({
  owners,
  properties,
  propertyInternals,
  onClose,
  onCreateOwner,
  onAssignOwner,
}: ManageOwnersSheetProps) {
  const [newOwnerName, setNewOwnerName] = useState('');
  const [addingOwner, setAddingOwner] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addNotice, setAddNotice] = useState<string | null>(null);

  const [savingPropertyId, setSavingPropertyId] = useState<string | null>(null);
  const [savedPropertyId, setSavedPropertyId] = useState<string | null>(null);
  const [propertyErrors, setPropertyErrors] = useState<Record<string, string>>(
    {}
  );

  // Inline create-and-assign flow for a specific property
  const [inlineNewForPropertyId, setInlineNewForPropertyId] = useState<
    string | null
  >(null);
  const [inlineOwnerName, setInlineOwnerName] = useState('');
  const [propertySearchQuery, setPropertySearchQuery] = useState('');

  const ownerById = useMemo(() => {
    const map = new Map<string, OwnerRecord>();
    for (const owner of owners) {
      map.set(owner.id, owner);
    }
    return map;
  }, [owners]);

  const internalByPropertyId = useMemo(() => {
    const map = new Map<string, PropertyInternalOwnerRecord>();
    for (const row of propertyInternals) {
      map.set(row.property_id, row);
    }
    return map;
  }, [propertyInternals]);

  const filteredProperties = useMemo(() => {
    if (!propertySearchQuery.trim()) return properties;
    return properties.filter((property) => {
      const internal = internalByPropertyId.get(property.id);
      const ownerId = internal?.owner_id ?? null;
      const resolvedOwner = ownerId ? ownerById.get(ownerId) : null;
      const ownerName =
        resolvedOwner?.name ?? (internal?.owner_name?.trim() || null);
      return matchesOwnerPropertySearch(
        {
          propertyName: property.name,
          propertyCode: property.property_code,
          ownerName,
        },
        propertySearchQuery
      );
    });
  }, [properties, internalByPropertyId, ownerById, propertySearchQuery]);

  const ownerPropertyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of propertyInternals) {
      if (row.owner_id) {
        counts.set(row.owner_id, (counts.get(row.owner_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [propertyInternals]);

  async function handleAddOwnerSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAddError(null);
    setAddNotice(null);

    const trimmed = newOwnerName.trim();
    if (!trimmed) {
      setAddError('Enter an owner name to add.');
      return;
    }

    setAddingOwner(true);
    try {
      const created = await onCreateOwner(trimmed);
      setNewOwnerName('');
      setAddNotice(`Added "${created.name}".`);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add owner.');
    } finally {
      setAddingOwner(false);
    }
  }

  async function handleSelectPropertyOwner(
    propertyId: string,
    selectedValue: string
  ) {
    if (selectedValue === NEW_OWNER_OPTION_VALUE) {
      setInlineNewForPropertyId(propertyId);
      setInlineOwnerName('');
      return;
    }

    setInlineNewForPropertyId((curr) => (curr === propertyId ? null : curr));
    setSavingPropertyId(propertyId);
    setSavedPropertyId(null);
    setPropertyErrors((prev) => {
      const next = { ...prev };
      delete next[propertyId];
      return next;
    });

    try {
      if (!selectedValue) {
        await onAssignOwner(propertyId, null, '');
      } else {
        const owner = owners.find((o) => o.id === selectedValue);
        await onAssignOwner(propertyId, selectedValue, owner?.name ?? '');
      }
      setSavedPropertyId(propertyId);
    } catch (err) {
      setPropertyErrors((prev) => ({
        ...prev,
        [propertyId]:
          err instanceof Error ? err.message : 'Failed to assign owner.',
      }));
    } finally {
      setSavingPropertyId(null);
    }
  }

  async function handleInlineCreateAndAssign(propertyId: string) {
    const trimmed = inlineOwnerName.trim();
    if (!trimmed) {
      setPropertyErrors((prev) => ({
        ...prev,
        [propertyId]: 'Enter the new owner name.',
      }));
      return;
    }

    setSavingPropertyId(propertyId);
    setSavedPropertyId(null);
    setPropertyErrors((prev) => {
      const next = { ...prev };
      delete next[propertyId];
      return next;
    });

    try {
      const created = await onCreateOwner(trimmed);
      await onAssignOwner(propertyId, created.id, created.name);
      setInlineNewForPropertyId(null);
      setInlineOwnerName('');
      setSavedPropertyId(propertyId);
    } catch (err) {
      setPropertyErrors((prev) => ({
        ...prev,
        [propertyId]:
          err instanceof Error ? err.message : 'Failed to create and assign owner.',
      }));
    } finally {
      setSavingPropertyId(null);
    }
  }

  return (
    <FullScreenSheet
      zIndex={50}
      animationClass="ops-animate-push-in"
      backgroundColor="var(--color-bone)"
      desktopWidthClass="md:w-[min(660px,92vw)]"
      onBackdropClick={onClose}
      role="dialog"
      ariaModal
      ariaLabelledBy="manage-owners-title"
    >
      {({ isKeyboardOpen }) => (
        <>
      {/* Fixed Header */}
      <header
        className="shrink-0 z-10 border-b px-4 pb-3"
        style={{
          backgroundColor: 'var(--color-forest-ink)',
          borderColor: 'rgba(195, 205, 167, 0.25)',
          paddingTop: 'max(16px, var(--safe-top))',
        }}
      >
        <div className="mx-auto flex max-w-[430px] md:max-w-none md:px-2 items-center justify-between gap-3">
          <div>
            <h2
              id="manage-owners-title"
              className="ops-screen-title ops-screen-title--on-forest"
            >
              Manage Owners
            </h2>
            <p
              className="mt-1 text-[13px] font-medium"
              style={{ color: 'var(--color-bone)', opacity: 0.8 }}
            >
              Link properties to existing or new owners
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Manage Owners"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'rgba(241, 239, 223, 0.12)',
              borderColor: 'rgba(241, 239, 223, 0.3)',
              color: 'var(--color-bone)',
            }}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-4"
        style={{
          paddingBottom: isKeyboardOpen
            ? '20px'
            : 'max(28px, var(--safe-bottom))',
        }}
      >
        <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 space-y-5">
          {/* Add New Owner Card */}
          <section className="ops-card space-y-3" aria-label="Add owner">
            <div className="flex items-center justify-between gap-2">
              <h3
                className="text-[15px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Owners Directory
              </h3>
              <span
                className="ops-pill ops-tabular"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  color: 'var(--color-graphite)',
                  border: '1px solid var(--color-moss)',
                }}
              >
                <Users size={13} strokeWidth={2} aria-hidden="true" />
                {owners.length} {owners.length === 1 ? 'Owner' : 'Owners'}
              </span>
            </div>

            <form
              onSubmit={handleAddOwnerSubmit}
              className="flex items-center gap-2"
              noValidate
            >
              <input
                type="text"
                value={newOwnerName}
                onChange={(e) => {
                  setNewOwnerName(e.target.value);
                  setAddError(null);
                  setAddNotice(null);
                }}
                placeholder="New owner full name"
                aria-label="New owner full name"
                className="ops-input flex-1"
                disabled={addingOwner}
              />
              <button
                type="submit"
                disabled={addingOwner}
                className="ops-btn-primary shrink-0 px-4"
              >
                <Plus
                  size={16}
                  strokeWidth={2.2}
                  style={{ color: 'var(--color-vivid-lime)' }}
                  aria-hidden="true"
                />
                {addingOwner ? 'Adding...' : 'Add'}
              </button>
            </form>

            {addError && (
              <p
                role="alert"
                className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--color-terracotta)',
                  color: 'var(--color-deep-rust)',
                }}
              >
                {addError}
              </p>
            )}

            {addNotice && (
              <p
                className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--color-sage)',
                  color: 'var(--color-forest-ink)',
                }}
              >
                {addNotice}
              </p>
            )}

            {owners.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {owners.map((owner) => {
                  const propCount = ownerPropertyCounts.get(owner.id) ?? 0;
                  return (
                    <span
                      key={owner.id}
                      className="ops-pill ops-tabular"
                      style={{
                        backgroundColor:
                          propCount > 0
                            ? 'var(--color-sage)'
                            : 'var(--color-bone)',
                        color:
                          propCount > 0
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-graphite)',
                        border:
                          propCount > 0
                            ? '1px solid var(--color-moss)'
                            : '1px solid var(--color-moss)',
                      }}
                    >
                      {owner.name} · {propCount}
                    </span>
                  );
                })}
              </div>
            )}
          </section>

          {/* Property Assignments */}
          <section className="space-y-3" aria-label="Property owner assignments">
            <h3
              className="px-1 text-[13px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Assign Properties
            </h3>

            {/* Search Assign Properties by Farm Stay Name, Owner Name, or Code */}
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
                value={propertySearchQuery}
                onChange={(e) => setPropertySearchQuery(e.target.value)}
                placeholder="Search farm stay, owner, or code..."
                aria-label="Search properties by farm stay name, owner name, or code"
                className="ops-input"
                style={{
                  borderRadius: 'var(--radius-search)',
                  paddingLeft: '44px',
                  paddingRight: propertySearchQuery.length > 0 ? '44px' : '16px',
                }}
              />
              {propertySearchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPropertySearchQuery('')}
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

            {filteredProperties.length === 0 && propertySearchQuery.trim() ? (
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
                    No farm stays or owners match “{propertySearchQuery.trim()}”.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPropertySearchQuery('')}
                  className="ops-btn-secondary min-h-[40px] px-5 py-2 text-[13px]"
                >
                  Clear search
                </button>
              </div>
            ) : (
              filteredProperties.map((property) => {
              const internal = internalByPropertyId.get(property.id);
              const assignedOwnerId = internal?.owner_id ?? '';
              const propertyCode = property.property_code?.trim().toUpperCase() || '';
              const isSaving = savingPropertyId === property.id;
              const isSaved = savedPropertyId === property.id;
              const isInlineCreating = inlineNewForPropertyId === property.id;
              const propError = propertyErrors[property.id];

              return (
                <div key={property.id} className="ops-card space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <p
                        className="text-[15px] font-semibold truncate"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {property.name}
                      </p>
                      {propertyCode && (
                        <span
                          className="ops-pill ops-tabular shrink-0"
                          style={{
                            backgroundColor: 'var(--color-bone)',
                            color: 'var(--color-graphite)',
                            border: '1px solid var(--color-moss)',
                          }}
                        >
                          {propertyCode}
                        </span>
                      )}
                    </div>

                    {isSaving ? (
                      <span
                        className="ops-pill"
                        style={{
                          backgroundColor: 'var(--color-bone)',
                          color: 'var(--color-graphite)',
                        }}
                      >
                        Saving...
                      </span>
                    ) : isSaved ? (
                      <span className="ops-pill ops-pill--sage">
                        <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                        Saved
                      </span>
                    ) : !assignedOwnerId ? (
                      <span className="ops-pill ops-pill--peach">
                        Unassigned
                      </span>
                    ) : null}
                  </div>

                  <OpsSelect
                    value={
                      isInlineCreating
                        ? NEW_OWNER_OPTION_VALUE
                        : assignedOwnerId
                    }
                    onChange={(val) =>
                      void handleSelectPropertyOwner(property.id, val)
                    }
                    disabled={isSaving}
                    ariaLabel={`Owner for ${property.name}`}
                    options={[
                      { value: '', label: 'Unassigned' },
                      ...owners.map((owner) => ({
                        value: owner.id,
                        label: owner.name,
                      })),
                      {
                        value: NEW_OWNER_OPTION_VALUE,
                        label: '+ Create & assign new owner...',
                      },
                    ]}
                  />

                  {isInlineCreating && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={inlineOwnerName}
                        onChange={(e) => setInlineOwnerName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleInlineCreateAndAssign(property.id);
                          }
                        }}
                        placeholder="Owner name"
                        aria-label={`New owner name for ${property.name}`}
                        className="ops-input flex-1"
                        disabled={isSaving}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void handleInlineCreateAndAssign(property.id)
                        }
                        disabled={isSaving}
                        className="ops-btn-primary shrink-0 px-4"
                      >
                        Assign
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInlineNewForPropertyId(null);
                          setInlineOwnerName('');
                        }}
                        disabled={isSaving}
                        className="ops-btn-secondary shrink-0 px-3"
                        aria-label="Cancel new owner"
                      >
                        <X size={16} strokeWidth={1.75} />
                      </button>
                    </div>
                  )}

                  {propError && (
                    <p
                      role="alert"
                      className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                      style={{
                        backgroundColor: 'var(--color-terracotta)',
                        color: 'var(--color-deep-rust)',
                      }}
                    >
                      {propError}
                    </p>
                  )}
                </div>
              );
            })
            )}
          </section>
        </div>
      </div>
        </>
      )}
    </FullScreenSheet>
  );
}
