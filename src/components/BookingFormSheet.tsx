import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { OpsSelect } from './OpsSelect';
import { FullScreenSheet } from './ViewportSheet';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useIsDesktop } from '../lib/mediaQuery';
import { FINAL_AMOUNT_MEDIUMS } from '../lib/constants';
import {
  fetchDayTypes,
  fetchSpecialDays,
  resolvePreviewDayType,
} from '../lib/dayTypes';
import {
  fetchPropertyOwnerPaymentHistory,
  upsertOwnerAmount,
} from '../lib/ownerAmounts';
import {
  computeDefaultOwnerAmount,
  type OwnerRateHistoryEntry,
} from '../lib/ownerDefaultAmount';
import { supabase } from '../lib/supabase';
import {
  calculateCheckOutDate,
  formatAed,
  formatPaymentTimestamp,
  formatShortDate,
  normalizePhoneE164,
} from '../lib/format';
import {
  DEFAULT_FULL_DAY_CHECK_IN_TIME,
  DEFAULT_FULL_DAY_CHECK_OUT_TIME,
  DEFAULT_HALF_DAY_CHECK_OUT_TIME,
  evaluateCandidateStay,
  formatTime12h,
  formatTurnoverDetail,
  getPropertyDefaultTimes,
  isTimeWindowValid,
} from '../lib/availability';
import {
  addPayment,
  checkBookingDeleteStatus,
  deleteBooking,
  fetchPropertyActiveBookings,
  fetchPropertyBlocks,
  saveBooking,
  searchCustomers,
} from '../lib/bookings';
import { searchGoogleContacts, syncGoogleContact } from '../lib/googleContacts';
import { parseLegacyContactName } from '../lib/legacyContactParser';
import { computeBookingPaymentSummary } from '../lib/payments';
import { useToast } from '../lib/toast';
import type { GoogleContactResult } from '../types/googleContacts';
import type {
  AddPaymentInput,
  BookingConfirmationRecord,
  BookingDeleteStatus,
  BookingListItem,
  BookingStatus,
  CustomerRecord,
  DayTypeRecord,
  DayTypesMutationEvent,
  DeleteBookingResult,
  PropertyBlockRecord,
  PropertyBookingSlot,
  PropertyOption,
  SpecialDayRecord,
} from '../types/bookings';
import { AddPaymentDrawer } from './AddPaymentDrawer';
import { AvailabilityCalendarSheet } from './AvailabilityCalendarSheet';
import { BookingEntryFormCard } from './BookingEntryFormCard';
import { ManageDayTypesSheet } from './ManageDayTypesSheet';
import { PropertySelect } from './PropertySelect';

type FormTab = 'details' | 'payments';

interface BookingFormSheetProps {
  initialBooking: BookingListItem | null;
  initialPropertyId?: string;
  initialCheckInDate?: string;
  properties: PropertyOption[];
  currentUserId: string;
  dayTypes?: DayTypeRecord[];
  specialDays?: SpecialDayRecord[];
  onDayTypesChanged?: (event: DayTypesMutationEvent) => Promise<void> | void;
  onClose: () => void;
  onBookingSaved: (saved: BookingListItem) => void;
  onBookingDeleted?: (result: DeleteBookingResult) => void;
}

export function BookingFormSheet({
  initialBooking,
  initialPropertyId,
  initialCheckInDate,
  properties,
  currentUserId,
  dayTypes: initialDayTypes,
  specialDays: initialSpecialDays,
  onDayTypesChanged,
  onClose,
  onBookingSaved,
  onBookingDeleted,
}: BookingFormSheetProps) {
  const { profile } = useAuth();
  const isCeo = profile?.role === 'ceo';
  const [booking, setBooking] = useState<BookingListItem | null>(initialBooking);
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<FormTab>('details');
  const isDesktop = useIsDesktop();

  const preselectedProperty = useMemo(() => {
    const pid = initialBooking?.property_id ?? initialPropertyId ?? '';
    return properties.find((p) => p.id === pid) ?? null;
  }, [initialBooking?.property_id, initialPropertyId, properties]);

  const initialDefaultTimes = useMemo(() => {
    const half = initialBooking ? initialBooking.num_days === 0.5 : false;
    return getPropertyDefaultTimes(preselectedProperty, half);
  }, [initialBooking, preselectedProperty]);

  // Booking Info state
  const [propertyId, setPropertyId] = useState(
    initialBooking?.property_id ?? initialPropertyId ?? ''
  );
  const [checkInDate, setCheckInDate] = useState(
    initialBooking?.check_in_date ?? initialCheckInDate ?? ''
  );
  const [isHalfDay, setIsHalfDay] = useState(
    initialBooking ? initialBooking.num_days === 0.5 : false
  );
  const [fullDays, setFullDays] = useState(
    initialBooking && initialBooking.num_days >= 1
      ? String(Math.round(initialBooking.num_days))
      : '1'
  );
  const [checkInTime, setCheckInTime] = useState(
    initialBooking?.check_in_time ??
      initialDefaultTimes.checkInTime ??
      DEFAULT_FULL_DAY_CHECK_IN_TIME
  );
  const [checkOutTime, setCheckOutTime] = useState(
    initialBooking?.check_out_time ??
      (initialBooking?.num_days === 0.5
        ? DEFAULT_HALF_DAY_CHECK_OUT_TIME
        : initialDefaultTimes.checkOutTime ?? DEFAULT_FULL_DAY_CHECK_OUT_TIME)
  );
  const [timesManuallyEdited, setTimesManuallyEdited] = useState(
    Boolean(initialBooking)
  );
  const [status, setStatus] = useState<BookingStatus>(
    initialBooking?.status ?? 'pending'
  );

  // Day Type state
  const [dayTypes, setDayTypes] = useState<DayTypeRecord[]>(
    initialDayTypes ?? []
  );
  const [specialDays, setSpecialDays] = useState<SpecialDayRecord[]>(
    initialSpecialDays ?? []
  );
  const [dayTypeManual, setDayTypeManual] = useState<boolean>(
    initialBooking?.day_type_manual ?? false
  );
  const [manualDayTypeId, setManualDayTypeId] = useState<string>(
    initialBooking?.day_type_manual ? initialBooking.day_type_id : ''
  );
  const [showManageDayTypes, setShowManageDayTypes] = useState(false);

  // CEO-only Owner Amount state (never queried or rendered for staff)
  const [ownerAmountInput, setOwnerAmountInput] = useState('');
  const [savedOwnerAmount, setSavedOwnerAmount] = useState<number | null>(null);
  const [ownerAmountDirty, setOwnerAmountDirty] = useState(false);
  const [loadingOwnerAmount, setLoadingOwnerAmount] = useState(false);
  const [savingOwnerAmount, setSavingOwnerAmount] = useState(false);
  const [ownerAmountError, setOwnerAmountError] = useState<string | null>(null);
  const [propertyOwnerHistory, setPropertyOwnerHistory] = useState<
    OwnerRateHistoryEntry[]
  >([]);

  // Live property availability state
  const [propertyBookings, setPropertyBookings] = useState<
    PropertyBookingSlot[]
  >([]);
  const [propertyBlocks, setPropertyBlocks] = useState<PropertyBlockRecord[]>(
    []
  );
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    null
  );
  const [availabilityReloadTick, setAvailabilityReloadTick] = useState(0);
  const [showCalendarSheet, setShowCalendarSheet] = useState(false);

  // Guest / Customer state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    initialBooking?.customer_id ?? null
  );
  const [guestName, setGuestName] = useState(
    initialBooking?.customer?.guest_name ?? ''
  );
  const [guestPhone, setGuestPhone] = useState(
    initialBooking?.customer?.phone ?? ''
  );
  const [companyName, setCompanyName] = useState(
    initialBooking?.customer?.company_name ?? ''
  );
  const [numPersons, setNumPersons] = useState(
    initialBooking ? String(initialBooking.num_persons) : '10'
  );

  // Google Contacts link (resource name) + pre-app legacy contact history
  const [linkedContactResourceName, setLinkedContactResourceName] = useState<
    string | null
  >(initialBooking?.customer?.google_contact_resource_name ?? null);
  const [legacyGoogleContactName, setLegacyGoogleContactName] = useState<
    string | null
  >(initialBooking?.customer?.legacy_google_contact_name ?? null);
  const [legacyPropertyCodes, setLegacyPropertyCodes] = useState<string>(
    initialBooking?.customer?.legacy_property_codes ?? ''
  );
  const [legacyCheckInDates, setLegacyCheckInDates] = useState<string>(
    initialBooking?.customer?.legacy_check_in_dates ?? ''
  );
  const [legacySnapshotCaptured, setLegacySnapshotCaptured] = useState<boolean>(
    initialBooking?.customer?.legacy_snapshot_captured ?? false
  );
  const [legacyDirty, setLegacyDirty] = useState(false);
  const [showLegacyHistory, setShowLegacyHistory] = useState(false);

  // Unified customer + Google Contacts search state
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<CustomerRecord[]>([]);
  const [googleResults, setGoogleResults] = useState<GoogleContactResult[]>([]);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [searchingGoogle, setSearchingGoogle] = useState(false);
  const [googleSearchError, setGoogleSearchError] = useState<string | null>(
    null
  );

  // Pricing state
  const [customerAmount, setCustomerAmount] = useState(
    initialBooking ? String(initialBooking.customer_amount) : ''
  );
  const [finalAmountMedium, setFinalAmountMedium] = useState(
    initialBooking?.final_amount_medium?.trim() || FINAL_AMOUNT_MEDIUMS[0]
  );
  const [extraExpense, setExtraExpense] = useState(
    initialBooking && initialBooking.extra_expense > 0
      ? String(initialBooking.extra_expense)
      : ''
  );
  const [extraExpenseDescription, setExtraExpenseDescription] = useState(
    initialBooking?.extra_expense_description ?? ''
  );
  const [securityDeposit, setSecurityDeposit] = useState(
    initialBooking !== null
      ? String(initialBooking.security_deposit ?? 500)
      : '500'
  );

  // Form feedback & drawers
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [showAddPaymentDrawer, setShowAddPaymentDrawer] = useState(false);

  // Delete booking confirmation modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [checkingDelete, setCheckingDelete] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState<BookingDeleteStatus | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingBooking, setDeletingBooking] = useState(false);

  const effectiveNumDays = useMemo(() => {
    if (isHalfDay) return 0.5;
    const parsed = Number(fullDays);
    return Number.isFinite(parsed) && parsed >= 1 ? Math.round(parsed) : 1;
  }, [isHalfDay, fullDays]);

  const checkOutDate = useMemo(
    () => calculateCheckOutDate(checkInDate, effectiveNumDays),
    [checkInDate, effectiveNumDays]
  );

  // Known property codes from public.properties (used by client-side legacy contact parser)
  const knownPropertyCodes = useMemo(
    () =>
      properties
        .map((p) => p.property_code?.trim().toUpperCase() ?? '')
        .filter(Boolean),
    [properties]
  );

  // Filter active properties (while always keeping the currently assigned property selectable on edit)
  const availableProperties = useMemo(() => {
    return properties.filter(
      (p) => p.is_active !== false || p.id === propertyId
    );
  }, [properties, propertyId]);

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === propertyId) ?? null,
    [properties, propertyId]
  );

  const reloadAvailability = useCallback(() => {
    setAvailabilityReloadTick((t) => t + 1);
  }, []);

  // Keep local Day Types & Special Days synced when updated by parent
  useEffect(() => {
    if (initialDayTypes) {
      setDayTypes(initialDayTypes);
    }
  }, [initialDayTypes]);

  useEffect(() => {
    if (initialSpecialDays) {
      setSpecialDays(initialSpecialDays);
    }
  }, [initialSpecialDays]);

  // Load Day Types & Special Days if not supplied by parent (e.g. from AvailabilityPage)
  useEffect(() => {
    if (initialDayTypes && initialDayTypes.length > 0 && initialSpecialDays) {
      return;
    }
    let cancelled = false;
    Promise.all([
      initialDayTypes && initialDayTypes.length > 0
        ? Promise.resolve(initialDayTypes)
        : fetchDayTypes(),
      initialSpecialDays
        ? Promise.resolve(initialSpecialDays)
        : fetchSpecialDays(),
    ])
      .then(([dtRows, sdRows]) => {
        if (!cancelled) {
          setDayTypes(dtRows);
          setSpecialDays(sdRows);
        }
      })
      .catch(() => {
        // Non-blocking fallback
      });
    return () => {
      cancelled = true;
    };
  }, [initialDayTypes, initialSpecialDays]);

  // CEO-only query for owner_payouts (strictly guarded by isCeo && booking?.id)
  useEffect(() => {
    if (!isCeo || !booking?.id) {
      setOwnerAmountInput('');
      setSavedOwnerAmount(null);
      setOwnerAmountDirty(false);
      setOwnerAmountError(null);
      setLoadingOwnerAmount(false);
      return;
    }

    const activeBookingId = booking.id;
    let cancelled = false;
    setLoadingOwnerAmount(true);
    setOwnerAmountDirty(false);
    setOwnerAmountError(null);

    async function loadOwnerAmount() {
      try {
        const { data, error: fetchErr } = await supabase
          .from('owner_payouts')
          .select('owner_amount')
          .eq('booking_id', activeBookingId)
          .maybeSingle();

        if (cancelled) return;
        if (fetchErr) {
          setOwnerAmountError(
            fetchErr.message || 'Unable to load owner amount.'
          );
          return;
        }
        if (
          data &&
          data.owner_amount !== null &&
          data.owner_amount !== undefined
        ) {
          const amt = Number(data.owner_amount);
          setSavedOwnerAmount(amt);
          setOwnerAmountInput(String(amt));
        } else {
          setSavedOwnerAmount(null);
          setOwnerAmountInput('');
        }
      } finally {
        if (!cancelled) {
          setLoadingOwnerAmount(false);
        }
      }
    }

    void loadOwnerAmount();

    return () => {
      cancelled = true;
    };
  }, [isCeo, booking?.id]);

  // CEO-only query for the selected property's paid owner payout history (used to suggest defaults)
  useEffect(() => {
    if (!isCeo || !propertyId) {
      setPropertyOwnerHistory([]);
      return;
    }

    let cancelled = false;
    fetchPropertyOwnerPaymentHistory(propertyId)
      .then((entries) => {
        if (!cancelled) {
          setPropertyOwnerHistory(entries);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPropertyOwnerHistory([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isCeo, propertyId]);

  const previewAutoDayType = useMemo(
    () => resolvePreviewDayType(checkInDate, dayTypes, specialDays),
    [checkInDate, dayTypes, specialDays]
  );

  const ownerAmountDefault = useMemo(() => {
    if (
      !isCeo ||
      loadingOwnerAmount ||
      savedOwnerAmount !== null ||
      status === 'cancelled' ||
      !propertyId ||
      !checkInDate ||
      propertyOwnerHistory.length === 0
    ) {
      return null;
    }

    const activeDayTypeId = dayTypeManual
      ? manualDayTypeId || null
      : (previewAutoDayType?.id ?? null);
    const activeDayTypeName = dayTypeManual
      ? (dayTypes.find((dt) => dt.id === manualDayTypeId)?.name ?? null)
      : (previewAutoDayType?.name ?? null);

    return computeDefaultOwnerAmount(
      {
        checkInDate,
        numDays: effectiveNumDays,
        status,
        dayTypeId: activeDayTypeId,
        dayTypeManual,
        dayTypeName: activeDayTypeName,
      },
      propertyOwnerHistory,
      dayTypes,
      specialDays
    );
  }, [
    isCeo,
    loadingOwnerAmount,
    savedOwnerAmount,
    status,
    propertyId,
    checkInDate,
    effectiveNumDays,
    dayTypeManual,
    manualDayTypeId,
    previewAutoDayType,
    propertyOwnerHistory,
    dayTypes,
    specialDays,
  ]);

  // Pre-fill owner amount with computed default when unset and unedited by the CEO
  useEffect(() => {
    if (!isCeo || loadingOwnerAmount || savedOwnerAmount !== null || ownerAmountDirty) {
      return;
    }
    setOwnerAmountInput(
      ownerAmountDefault !== null ? String(ownerAmountDefault.amount) : ''
    );
  }, [isCeo, loadingOwnerAmount, savedOwnerAmount, ownerAmountDirty, ownerAmountDefault]);

  const matchingSpecialDay = useMemo(
    () => specialDays.find((sd) => sd.date === checkInDate) ?? null,
    [specialDays, checkInDate]
  );

  // Load live non-cancelled bookings & blocked dates for the selected property
  useEffect(() => {
    if (!propertyId) {
      setPropertyBookings([]);
      setPropertyBlocks([]);
      setLoadingAvailability(false);
      setAvailabilityError(null);
      return;
    }

    let cancelled = false;
    setLoadingAvailability(true);
    setAvailabilityError(null);

    Promise.all([
      fetchPropertyActiveBookings(propertyId),
      fetchPropertyBlocks(propertyId),
    ])
      .then(([slots, blocks]) => {
        if (!cancelled) {
          setPropertyBookings(slots);
          setPropertyBlocks(blocks);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPropertyBookings([]);
          setPropertyBlocks([]);
          setAvailabilityError(
            err instanceof Error
              ? err.message
              : 'Unable to check property availability.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingAvailability(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId, availabilityReloadTick]);

  const timeWindowValid = useMemo(
    () =>
      isTimeWindowValid(
        checkInDate,
        checkInTime,
        effectiveNumDays,
        checkOutTime
      ),
    [checkInDate, checkInTime, effectiveNumDays, checkOutTime]
  );

  const candidateEval = useMemo(() => {
    if (!propertyId || !checkInDate || !timeWindowValid) return null;
    return evaluateCandidateStay({
      checkInDate,
      checkInTime,
      numDays: effectiveNumDays,
      checkOutTime,
      propertyBookings,
      propertyBlocks,
      excludeBookingId: booking?.id ?? null,
    });
  }, [
    propertyId,
    checkInDate,
    checkInTime,
    effectiveNumDays,
    checkOutTime,
    propertyBookings,
    propertyBlocks,
    booking?.id,
    timeWindowValid,
  ]);

  const activeConflicts = useMemo(
    () => (status === 'cancelled' ? [] : (candidateEval?.conflicts ?? [])),
    [status, candidateEval]
  );

  const activeBlockConflicts = useMemo(
    () =>
      status === 'cancelled' ? [] : (candidateEval?.blockConflicts ?? []),
    [status, candidateEval]
  );

  const hasAnyConflict =
    activeConflicts.length > 0 || activeBlockConflicts.length > 0;

  const activeTightTurnovers = useMemo(
    () =>
      status === 'cancelled' ? [] : (candidateEval?.tightTurnovers ?? []),
    [status, candidateEval]
  );

  function handlePropertyChange(nextPropertyId: string) {
    setPropertyId(nextPropertyId);
    setError(null);
    if (!nextPropertyId) {
      if (!booking) {
        setCheckInDate('');
      }
      return;
    }
    if (!timesManuallyEdited) {
      const nextProp = properties.find((p) => p.id === nextPropertyId) ?? null;
      const defaults = getPropertyDefaultTimes(nextProp, isHalfDay);
      setCheckInTime(defaults.checkInTime);
      setCheckOutTime(defaults.checkOutTime);
    }
  }

  function handleSetHalfDay(nextHalfDay: boolean) {
    setIsHalfDay(nextHalfDay);
    setError(null);
    if (!timesManuallyEdited) {
      const defaults = getPropertyDefaultTimes(selectedProperty, nextHalfDay);
      setCheckInTime(defaults.checkInTime);
      setCheckOutTime(defaults.checkOutTime);
    } else if (nextHalfDay && checkOutTime <= checkInTime) {
      if (checkInTime < DEFAULT_HALF_DAY_CHECK_OUT_TIME) {
        setCheckOutTime(DEFAULT_HALF_DAY_CHECK_OUT_TIME);
      }
    }
  }

  function handleOpenCalendar() {
    if (!propertyId || !timeWindowValid) return;
    setError(null);
    if (availabilityError) {
      reloadAvailability();
    }
    setShowCalendarSheet(true);
  }

  useEffect(() => {
    const trimmed = customerQuery.trim();
    if (!trimmed) {
      setCustomerResults([]);
      setGoogleResults([]);
      setSearchingCustomers(false);
      setSearchingGoogle(false);
      setGoogleSearchError(null);
      return;
    }

    let cancelled = false;
    setSearchingCustomers(true);
    setGoogleSearchError(null);
    if (trimmed.length >= 2) {
      setSearchingGoogle(true);
    } else {
      setGoogleResults([]);
      setSearchingGoogle(false);
    }

    const timer = window.setTimeout(() => {
      searchCustomers(trimmed)
        .then((rows) => {
          if (!cancelled) {
            setCustomerResults(rows);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCustomerResults([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingCustomers(false);
          }
        });

      if (trimmed.length >= 2) {
        searchGoogleContacts(trimmed)
          .then((rows) => {
            if (!cancelled) {
              setGoogleResults(rows);
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setGoogleResults([]);
              setGoogleSearchError(
                err instanceof Error
                  ? err.message
                  : 'Google Contacts unavailable.'
              );
            }
          })
          .finally(() => {
            if (!cancelled) {
              setSearchingGoogle(false);
            }
          });
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerQuery]);

  // Avoid duplicate rows when a Google Contact already matches an app customer
  const visibleGoogleResults = useMemo(() => {
    if (googleResults.length === 0) return [];
    const existingResources = new Set(
      customerResults
        .map((c) => c.google_contact_resource_name)
        .filter((r): r is string => Boolean(r))
    );
    const existingPhones = new Set(
      customerResults.map((c) => normalizePhoneE164(c.phone)).filter(Boolean)
    );
    return googleResults.filter((g) => {
      if (existingResources.has(g.resourceName)) return false;
      if (g.phone && existingPhones.has(normalizePhoneE164(g.phone))) {
        return false;
      }
      return true;
    });
  }, [customerResults, googleResults]);

  function handleSelectCustomer(cust: CustomerRecord) {
    setSelectedCustomerId(cust.id);
    setGuestName(cust.guest_name);
    setGuestPhone(cust.phone);
    setCompanyName(cust.company_name ?? '');
    setLinkedContactResourceName(cust.google_contact_resource_name ?? null);
    setLegacyGoogleContactName(cust.legacy_google_contact_name ?? null);
    setLegacyPropertyCodes(cust.legacy_property_codes ?? '');
    setLegacyCheckInDates(cust.legacy_check_in_dates ?? '');
    setLegacySnapshotCaptured(Boolean(cust.legacy_snapshot_captured));
    setLegacyDirty(false);
    setShowLegacyHistory(false);
    setCustomerQuery('');
    setCustomerResults([]);
    setGoogleResults([]);
    setGoogleSearchError(null);
  }

  function handleClearSelectedCustomer() {
    setSelectedCustomerId(null);
    setGuestName('');
    setGuestPhone('');
    setCompanyName('');
    setLinkedContactResourceName(null);
    setLegacyGoogleContactName(null);
    setLegacyPropertyCodes('');
    setLegacyCheckInDates('');
    setLegacySnapshotCaptured(false);
    setLegacyDirty(false);
    setShowLegacyHistory(false);
  }

  function handleSelectGoogleContact(contact: GoogleContactResult) {
    const normalized = contact.phone ? normalizePhoneE164(contact.phone) : '';
    if (normalized) setGuestPhone(normalized);

    const parsed = parseLegacyContactName(
      contact.displayName,
      knownPropertyCodes
    );

    // Fill Guest Name with the cleaned name (stripping R / codes / dates) when empty,
    // switching from another linked contact, or replacing an uncleaned legacy contact name.
    const shouldReplaceGuestName =
      !guestName.trim() ||
      Boolean(linkedContactResourceName) ||
      parseLegacyContactName(guestName, knownPropertyCodes).matched;
    if (shouldReplaceGuestName) {
      setGuestName(parsed.guestName || contact.displayName);
    }

    setLinkedContactResourceName(contact.resourceName);
    setLegacyGoogleContactName(contact.displayName);
    setLegacyPropertyCodes(parsed.propertyCodes.join(' '));
    setLegacyCheckInDates(parsed.checkInDates.join(' '));
    setLegacySnapshotCaptured(true);
    setLegacyDirty(true);
    setShowLegacyHistory(true);
    setCustomerQuery('');
    setCustomerResults([]);
    setGoogleResults([]);
    setGoogleSearchError(null);
  }

  /** Fire-and-forget: never blocks or fails the booking save or delete. */
  async function syncInBackground(
    customerId: string,
    context: 'saved' | 'deleted' = 'saved'
  ) {
    try {
      await syncGoogleContact(customerId);
      toast.success('Synced to Google Contacts');
    } catch {
      toast.warning(
        context === 'deleted'
          ? 'Booking deleted · Google Contacts sync failed'
          : 'Booking saved · Google Contacts sync failed'
      );
    }
  }

  async function persistBooking(): Promise<BookingListItem | null> {
    setError(null);
    setSaveNotice(null);

    if (!propertyId) {
      setError('Select a property.');
      return null;
    }
    if (!timeWindowValid) {
      setError('Check-out time must be after check-in time.');
      return null;
    }
    if (!checkInDate) {
      setError('Select a check-in date from the availability calendar.');
      return null;
    }
    if (status !== 'cancelled') {
      if (loadingAvailability) {
        setError('Checking property availability. Please try again in a moment.');
        return null;
      }
      if (availabilityError) {
        setError('Could not verify property availability. Retry before saving.');
        return null;
      }
      if (activeConflicts.length > 0) {
        const first = activeConflicts[0];
        setError(
          `Selected dates overlap with booking #${first.booking_code} (${formatShortDate(first.check_in_date)} ${formatTime12h(first.check_in_time)} → ${formatShortDate(first.check_out_date)} ${formatTime12h(first.check_out_time)}). Pick a green date on the calendar.`
        );
        return null;
      }
      if (activeBlockConflicts.length > 0) {
        const firstBlock = activeBlockConflicts[0];
        setError(
          `Selected dates are blocked for this property (${formatShortDate(firstBlock.start_date)}${firstBlock.end_date !== firstBlock.start_date ? ` → ${formatShortDate(firstBlock.end_date)}` : ''}${firstBlock.reason ? ` · ${firstBlock.reason}` : ''}). Pick a green date on the calendar.`
        );
        return null;
      }
    }

    const parsedPersons = Number(numPersons);
    if (!Number.isInteger(parsedPersons) || parsedPersons < 1) {
      setError('Enter a valid number of persons (at least 1).');
      return null;
    }

    const parsedAmount = Number(customerAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || customerAmount.trim() === '') {
      setError('Enter the agreed Customer Amount in AED.');
      return null;
    }

    const trimmedExtraExpense = extraExpense.trim();
    const parsedExtraExpense =
      trimmedExtraExpense === '' ? 0 : Number(trimmedExtraExpense);
    if (!Number.isFinite(parsedExtraExpense) || parsedExtraExpense < 0) {
      setError('Enter a valid Extra Expense amount in AED (0 or greater).');
      return null;
    }

    const trimmedDeposit = securityDeposit.trim();
    const parsedSecurityDeposit =
      trimmedDeposit === '' ? 500 : Number(trimmedDeposit);
    if (!Number.isFinite(parsedSecurityDeposit) || parsedSecurityDeposit < 0) {
      setError('Enter a valid Security Deposit in AED (0 or greater).');
      return null;
    }

    if (!guestName.trim()) {
      setError('Guest Name is required.');
      return null;
    }

    const normalizedPhone = normalizePhoneE164(guestPhone);
    if (!normalizedPhone || normalizedPhone.replace(/\D/g, '').length < 7) {
      setError('Enter a valid Guest Phone number.');
      return null;
    }

    const trimmedOwnerAmount = ownerAmountInput.trim();
    let parsedOwnerAmount: number | null = null;
    if (isCeo && ownerAmountDirty && trimmedOwnerAmount !== '') {
      const candidate = Number(trimmedOwnerAmount);
      if (!Number.isFinite(candidate) || candidate < 0) {
        setError('Enter a valid Owner Amount in AED (0 or greater).');
        return null;
      }
      parsedOwnerAmount = candidate;
    }

    setSaving(true);
    try {
      const saved = await saveBooking({
        bookingId: booking?.id,
        customerId: selectedCustomerId,
        guestName: guestName.trim(),
        guestPhone: normalizedPhone,
        companyName: companyName.trim(),
        // Only send a known link; never null it out (a phone-matched customer may already be linked)
        googleContactResourceName: linkedContactResourceName ?? undefined,
        ...(legacyDirty
          ? {
              legacyGoogleContactName,
              legacyPropertyCodes,
              legacyCheckInDates,
              legacySnapshotCaptured,
            }
          : {}),
        propertyId,
        checkInDate,
        checkInTime,
        numDays: effectiveNumDays,
        checkOutDate,
        checkOutTime,
        numPersons: parsedPersons,
        customerAmount: parsedAmount,
        finalAmountMedium,
        extraExpense: parsedExtraExpense,
        extraExpenseDescription: extraExpenseDescription.trim(),
        securityDeposit: parsedSecurityDeposit,
        status,
        dayTypeManual,
        dayTypeId: dayTypeManual ? manualDayTypeId : null,
        createdBy: currentUserId,
      });

      if (isCeo && ownerAmountDirty && parsedOwnerAmount !== null) {
        try {
          const payout = await upsertOwnerAmount(saved.id, parsedOwnerAmount);
          setSavedOwnerAmount(payout.owner_amount);
          setOwnerAmountInput(String(payout.owner_amount));
          setOwnerAmountDirty(false);
          setOwnerAmountError(null);
        } catch (ownerErr) {
          setOwnerAmountError(
            ownerErr instanceof Error
              ? ownerErr.message
              : 'Booking saved, but failed to save owner amount.'
          );
        }
      }

      const previousCustomerId = booking?.customer_id ?? null;
      setBooking(saved);
      setDayTypeManual(saved.day_type_manual);
      setManualDayTypeId(saved.day_type_manual ? saved.day_type_id : '');
      setSelectedCustomerId(saved.customer_id);
      if (saved.customer) {
        setGuestName(saved.customer.guest_name);
        setGuestPhone(saved.customer.phone);
        setCompanyName(saved.customer.company_name ?? '');
        setLinkedContactResourceName(
          saved.customer.google_contact_resource_name ?? null
        );
        setLegacyGoogleContactName(
          saved.customer.legacy_google_contact_name ?? null
        );
        setLegacyPropertyCodes(saved.customer.legacy_property_codes ?? '');
        setLegacyCheckInDates(saved.customer.legacy_check_in_dates ?? '');
        setLegacySnapshotCaptured(
          Boolean(saved.customer.legacy_snapshot_captured)
        );
        setLegacyDirty(false);
      }
      onBookingSaved(saved);
      reloadAvailability();
      setSaveNotice(
        booking
          ? `Booking #${saved.booking_code} updated.`
          : `Booking #${saved.booking_code} created. Send the Entry Form & Emirates ID link on WhatsApp below.`
      );

      // Background Google Contacts sync (create / edit / cancel all land here).
      // If the booking moved to a different customer, refresh the previous one too.
      const customerIdsToSync = new Set<string>([saved.customer_id]);
      if (previousCustomerId && previousCustomerId !== saved.customer_id) {
        customerIdsToSync.add(previousCustomerId);
      }
      for (const customerId of customerIdsToSync) {
        void syncInBackground(customerId);
      }
      return saved;
    } catch (err) {
      reloadAvailability();
      setError(err instanceof Error ? err.message : 'Failed to save booking.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndOpenPayment() {
    const saved = await persistBooking();
    if (saved) {
      setActiveTab('payments');
      setShowAddPaymentDrawer(true);
    }
  }

  async function handleDayTypesChanged(event: DayTypesMutationEvent) {
    const [dtRows, sdRows] = await Promise.all([
      fetchDayTypes(),
      fetchSpecialDays(),
    ]);
    setDayTypes(dtRows);
    setSpecialDays(sdRows);

    if (event.type === 'created') {
      setDayTypeManual(true);
      setManualDayTypeId(event.dayType.id);
    } else if (event.type === 'renamed') {
      setBooking((prev) =>
        prev && prev.day_type_id === event.dayType.id
          ? {
              ...prev,
              day_type: {
                id: event.dayType.id,
                slug: event.dayType.slug,
                name: event.dayType.name,
                is_system: event.dayType.is_system,
              },
            }
          : prev
      );
    } else if (event.type === 'deleted') {
      if (manualDayTypeId === event.dayTypeId) {
        setDayTypeManual(false);
        setManualDayTypeId('');
      }
      if (booking?.day_type_id === event.dayTypeId) {
        setDayTypeManual(false);
        setManualDayTypeId('');
        const resolved = resolvePreviewDayType(
          booking.check_in_date,
          dtRows,
          sdRows
        );
        setBooking((prev) =>
          prev
            ? {
                ...prev,
                day_type_manual: false,
                day_type_id: resolved?.id ?? prev.day_type_id,
                day_type: resolved
                  ? {
                      id: resolved.id,
                      slug: resolved.slug,
                      name: resolved.name,
                      is_system: resolved.is_system,
                    }
                  : null,
              }
            : prev
        );
      }
    }

    await onDayTypesChanged?.(event);
  }

  useEffect(() => {
    if (!showDeleteModal) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !deletingBooking) {
        setShowDeleteModal(false);
        setDeleteError(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showDeleteModal, deletingBooking]);

  async function handleOpenDeleteModal() {
    if (!booking || saving || deletingBooking) return;
    setShowDeleteModal(true);
    setCheckingDelete(true);
    setDeleteStatus(null);
    setDeleteError(null);
    try {
      const result = await checkBookingDeleteStatus(booking.id);
      setDeleteStatus(result);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Unable to check booking delete status.'
      );
    } finally {
      setCheckingDelete(false);
    }
  }

  function handleCloseDeleteModal() {
    if (deletingBooking) return;
    setShowDeleteModal(false);
    setDeleteError(null);
  }

  async function handleConfirmDeleteBooking() {
    if (
      !booking ||
      checkingDelete ||
      deletingBooking ||
      !deleteStatus?.can_delete
    ) {
      return;
    }

    setDeletingBooking(true);
    setDeleteError(null);
    try {
      const result = await deleteBooking(booking.id);
      toast.success(`Deleted booking #${result.booking_code}`);
      void syncInBackground(result.customer_id, 'deleted');
      onBookingDeleted?.(result);
      onClose();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Failed to delete booking.'
      );
    } finally {
      setDeletingBooking(false);
    }
  }

  async function handleQuickSaveOwnerAmount() {
    if (!isCeo || !booking?.id) return;
    setOwnerAmountError(null);
    const parsed = Number(ownerAmountInput);
    if (
      ownerAmountInput.trim() === '' ||
      !Number.isFinite(parsed) ||
      parsed < 0
    ) {
      setOwnerAmountError('Enter a valid Owner Amount in AED (0 or greater).');
      return;
    }

    setSavingOwnerAmount(true);
    try {
      const payout = await upsertOwnerAmount(booking.id, parsed);
      setSavedOwnerAmount(payout.owner_amount);
      setOwnerAmountInput(String(payout.owner_amount));
      setOwnerAmountDirty(false);
      toast.success('Owner amount saved');
    } catch (err) {
      setOwnerAmountError(
        err instanceof Error ? err.message : 'Failed to save owner amount.'
      );
    } finally {
      setSavingOwnerAmount(false);
    }
  }

  async function handleAddPayment(input: AddPaymentInput) {
    const newPayment = await addPayment(input);
    if (!booking) return;

    const updatedPayments = [...booking.payments, newPayment];
    const isPositivePayment =
      newPayment.amount > 0 && newPayment.payment_type !== 'refund';
    const nextStatus: BookingStatus =
      booking.status === 'pending' && isPositivePayment
        ? 'confirmed'
        : booking.status;
    const summary = computeBookingPaymentSummary({
      status: nextStatus,
      customer_amount: booking.customer_amount,
      payments: updatedPayments,
    });
    const updatedBooking: BookingListItem = {
      ...booking,
      status: nextStatus,
      payments: updatedPayments,
      total_paid: summary.totalPaid,
      pending_balance: summary.pendingBalance,
    };

    if (nextStatus !== status) {
      setStatus(nextStatus);
    }
    setBooking(updatedBooking);
    onBookingSaved(updatedBooking);
    reloadAvailability();
  }

  const paymentSummary = booking
    ? computeBookingPaymentSummary({
        status: booking.status,
        customer_amount: booking.customer_amount,
        payments: booking.payments,
      })
    : computeBookingPaymentSummary({
        status,
        customer_amount: Number(customerAmount) || 0,
        payments: [],
      });
  const totalPaid = paymentSummary.totalPaid;
  const pendingBalance = paymentSummary.pendingBalance;
  const isPaidInFull = pendingBalance <= 0;

  return (
    <>
      <FullScreenSheet
        zIndex={50}
        animationClass="ops-animate-push-in"
        backgroundColor="var(--color-bone)"
        desktopWidthClass="md:w-[min(720px,92vw)] lg:w-[min(1060px,94vw)]"
        onBackdropClick={onClose}
      >
        {({ isKeyboardOpen }) => (
          <>
            {/* Fixed Top Header with Segmented Switcher */}
            <header
              className="shrink-0 z-20 border-b px-4 md:px-6 pb-3"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
                paddingTop: 'max(14px, var(--safe-top))',
              }}
            >
        <div className="mx-auto max-w-[430px] md:max-w-none space-y-3">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to Bookings"
              className="ops-pressable flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer lg:hidden"
              style={{
                backgroundColor: 'var(--color-white)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-charcoal)',
              }}
            >
              <ArrowLeft size={18} strokeWidth={1.75} />
            </button>

            <h1 className="ops-screen-title text-center lg:text-left">
              {booking ? `Booking #${booking.booking_code}` : 'New Booking'}
            </h1>

            <div className="w-10 lg:hidden" aria-hidden="true" />

            <button
              type="button"
              onClick={onClose}
              aria-label="Close booking panel"
              className="ops-pressable hidden lg:flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer"
              style={{
                backgroundColor: 'var(--color-white)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-charcoal)',
              }}
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>

          {/* 100px-radius Segmented Switcher: Details / Payments (hidden on ≥1024px where both show side-by-side) */}
          <div
            role="tablist"
            aria-label="Booking sections"
            className="relative grid grid-cols-2 gap-1 rounded-full border p-1 lg:hidden"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                width: 'calc(50% - 4px)',
                backgroundColor: 'var(--color-forest-ink)',
                transform:
                  activeTab === 'payments'
                    ? 'translateX(100%)'
                    : 'translateX(0)',
              }}
            />
            {(
              [
                { id: 'details', label: 'Details' },
                {
                  id: 'payments',
                  label: booking
                    ? `Payments (${booking.payments.length})`
                    : 'Payments',
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setError(null);
                    setActiveTab(tab.id);
                  }}
                  className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                  style={{
                    color: active
                      ? 'var(--color-bone)'
                      : 'var(--color-graphite)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div
          className="mx-auto max-w-[430px] md:max-w-none px-4 md:px-6 pt-4 md:pt-5 space-y-4"
          style={{
            paddingBottom:
              isDesktop || activeTab === 'details'
                ? '24px'
                : isKeyboardOpen
                  ? '16px'
                  : 'max(28px, var(--safe-bottom))',
          }}
        >
        {error && (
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
        )}

        {saveNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-[16px] px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--color-sage)',
              color: 'var(--color-forest-ink)',
            }}
          >
            <span className="flex items-center gap-2">
              <Check size={16} strokeWidth={2.2} aria-hidden="true" />
              {saveNotice}
            </span>
            {!isDesktop && activeTab === 'details' && booking && (
              <button
                type="button"
                onClick={() => setActiveTab('payments')}
                className="shrink-0 rounded-full border-0 px-3 py-1 text-[12px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--color-forest-ink)',
                  color: 'var(--color-vivid-lime)',
                }}
              >
                Add Payment →
              </button>
            )}
          </div>
        )}

        <div className={isDesktop ? 'grid grid-cols-12 gap-6 items-start' : undefined}>
        {(isDesktop || activeTab === 'details') && (
          <form
            id="booking-details-form"
            key="details-tab"
            onSubmit={(e) => {
              e.preventDefault();
              void persistBooking();
            }}
            className={`ops-animate-fade-in space-y-4 ${isDesktop ? 'col-span-7' : ''}`}
            noValidate
          >
            {/* Section 1: Booking Info */}
            <div className="ops-card space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2
                  className="text-[13px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Booking Info
                </h2>
                <span
                  className="ops-tabular rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    color: booking
                      ? 'var(--color-charcoal)'
                      : 'var(--color-graphite)',
                    border: '1px solid var(--color-moss)',
                  }}
                >
                  {booking ? `#${booking.booking_code}` : 'Auto ID on save'}
                </span>
              </div>

              {/* 1. Property (always first) */}
              <div>
                <label
                  htmlFor="booking-property"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Property
                </label>
                <PropertySelect
                  id="booking-property"
                  value={propertyId}
                  properties={availableProperties}
                  onChange={handlePropertyChange}
                  placeholder="Select property..."
                />
              </div>

              {/* 2. Duration: Half Day (0.5) OR numeric full days */}
              <div className="space-y-2">
                <span
                  className="block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Duration
                </span>
                <div
                  className="relative grid grid-cols-2 gap-1 rounded-full border p-1"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor: 'var(--color-moss)',
                  }}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      width: 'calc(50% - 4px)',
                      backgroundColor: 'var(--color-forest-ink)',
                      transform: isHalfDay
                        ? 'translateX(100%)'
                        : 'translateX(0)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleSetHalfDay(false)}
                    className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                    style={{
                      color: !isHalfDay
                        ? 'var(--color-bone)'
                        : 'var(--color-graphite)',
                    }}
                  >
                    Full Days
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetHalfDay(true)}
                    className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                    style={{
                      color: isHalfDay
                        ? 'var(--color-bone)'
                        : 'var(--color-graphite)',
                    }}
                  >
                    Half Day (0.5)
                  </button>
                </div>

                <div
                  className="ops-collapse"
                  data-open={!isHalfDay}
                  aria-hidden={isHalfDay}
                >
                  <div>
                    <input
                      id="booking-days"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      value={fullDays}
                      onChange={(e) => setFullDays(e.target.value)}
                      placeholder="Number of days"
                      aria-label="Number of full days"
                      disabled={isHalfDay}
                      tabIndex={isHalfDay ? -1 : 0}
                      className="ops-input ops-tabular"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Check-in & Check-out Times */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="min-w-0">
                    <label
                      htmlFor="booking-checkin-time"
                      className="mb-1.5 block text-[12px] font-semibold"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      Check-in Time
                    </label>
                    <input
                      id="booking-checkin-time"
                      type="time"
                      value={checkInTime}
                      onChange={(e) => {
                        setCheckInTime(e.target.value);
                        setTimesManuallyEdited(true);
                        setError(null);
                      }}
                      className="ops-input ops-tabular"
                      required
                    />
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="booking-checkout-time"
                      className="mb-1.5 block text-[12px] font-semibold"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      Check-out Time
                    </label>
                    <input
                      id="booking-checkout-time"
                      type="time"
                      value={checkOutTime}
                      onChange={(e) => {
                        setCheckOutTime(e.target.value);
                        setTimesManuallyEdited(true);
                        setError(null);
                      }}
                      className="ops-input ops-tabular"
                      required
                    />
                  </div>
                </div>

                {!timeWindowValid && (
                  <p
                    role="alert"
                    className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--color-terracotta)',
                      color: 'var(--color-deep-rust)',
                    }}
                  >
                    For a Half-Day stay, check-out time must be later than
                    check-in time.
                  </p>
                )}
              </div>

              {/* 4. Check-in Date (Availability Calendar Trigger) */}
              <div>
                <span
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Check-in Date
                </span>
                <button
                  id="booking-checkin"
                  type="button"
                  disabled={!propertyId || !timeWindowValid}
                  onClick={handleOpenCalendar}
                  className="ops-input ops-tabular flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor:
                      !propertyId || !timeWindowValid
                        ? 'var(--color-bone)'
                        : 'var(--color-white)',
                    borderColor:
                      hasAnyConflict
                        ? 'var(--color-deep-rust)'
                        : 'var(--color-moss)',
                  }}
                >
                  <span
                    className="flex items-center gap-2 min-w-0 truncate"
                    style={{
                      color: checkInDate
                        ? 'var(--color-charcoal)'
                        : 'var(--color-graphite)',
                    }}
                  >
                    <Calendar
                      size={17}
                      strokeWidth={1.85}
                      className="shrink-0"
                      style={{ color: 'var(--color-forest-ink)' }}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {!propertyId
                        ? 'Select a property first'
                        : !timeWindowValid
                          ? 'Fix check-out time first'
                          : checkInDate
                            ? `${formatShortDate(checkInDate)} · ${formatTime12h(checkInTime)}`
                            : 'Tap to open availability calendar'}
                    </span>
                  </span>

                  {propertyId && timeWindowValid && (
                    <span
                      className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--color-sage)',
                        color: 'var(--color-forest-ink)',
                      }}
                    >
                      {loadingAvailability
                        ? 'Loading...'
                        : checkInDate
                          ? 'Change'
                          : 'Calendar'}
                    </span>
                  )}
                </button>

                {availabilityError && propertyId && (
                  <div
                    role="alert"
                    className="mt-2 flex items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--color-terracotta)',
                      color: 'var(--color-deep-rust)',
                    }}
                  >
                    <span>{availabilityError}</span>
                    <button
                      type="button"
                      onClick={reloadAvailability}
                      className="shrink-0 rounded-full border-0 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--color-deep-rust)',
                        color: 'var(--color-white)',
                      }}
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>

              {/* 5. Check-out Date (auto-calculated live) */}
              <div>
                <span
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Check-out Date
                </span>
                <div
                  className="ops-input ops-tabular flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    color: checkOutDate
                      ? 'var(--color-charcoal)'
                      : 'var(--color-graphite)',
                  }}
                >
                  <span>
                    {checkOutDate
                      ? `${formatShortDate(checkOutDate)} · ${formatTime12h(checkOutTime)}`
                      : 'Select check-in date'}
                  </span>
                  {checkOutDate && (
                    <span
                      className="text-[12px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {checkOutDate}
                    </span>
                  )}
                </div>
              </div>

              {/* Live Overlap / Blocked Blocker Banner */}
              {hasAnyConflict && (
                <div
                  role="alert"
                  className="rounded-[16px] px-3.5 py-3 space-y-2"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      size={16}
                      strokeWidth={2.2}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-1 text-[12px]">
                      <p className="font-semibold">
                        {activeConflicts.length > 0
                          ? 'Date & time overlap — cannot save booking'
                          : 'Dates are blocked — cannot save booking'}
                      </p>
                      {activeBlockConflicts.map((blk) => (
                        <p key={blk.id} className="ops-tabular leading-snug">
                          Blocked{' '}
                          {blk.is_full_day
                            ? blk.start_date === blk.end_date
                              ? `${formatShortDate(blk.start_date)} (Full Stay-Day)`
                              : `${formatShortDate(blk.start_date)} → ${formatShortDate(blk.end_date)} (Full Stay-Days)`
                            : `${formatShortDate(blk.start_date)} ${formatTime12h(blk.start_time)} → ${formatShortDate(blk.end_date)} ${formatTime12h(blk.end_time)}`}
                          {blk.reason ? ` · ${blk.reason}` : ''}
                        </p>
                      ))}
                      {activeConflicts.map((c) => (
                        <p key={c.id} className="ops-tabular leading-snug">
                          Overlaps <strong>#{c.booking_code}</strong> ({c.guest_name}
                          ): {formatShortDate(c.check_in_date)}{' '}
                          {formatTime12h(c.check_in_time)} →{' '}
                          {formatShortDate(c.check_out_date)}{' '}
                          {formatTime12h(c.check_out_time)}
                        </p>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenCalendar}
                    className="rounded-full border-0 px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--color-deep-rust)',
                      color: 'var(--color-white)',
                    }}
                  >
                    Pick another date
                  </button>
                </div>
              )}

              {/* Live Tight-Turnover Warning (< 2 hrs gap — saving allowed) */}
              {!hasAnyConflict &&
                activeTightTurnovers.length > 0 && (
                  <div
                    role="status"
                    className="rounded-[16px] border px-3.5 py-3 space-y-1"
                    style={{
                      backgroundColor: 'var(--color-peach)',
                      borderColor: 'var(--color-moss)',
                      color: 'var(--color-charcoal)',
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <Clock
                        size={16}
                        strokeWidth={2.2}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5 text-[12px]">
                        <p className="font-semibold">
                          Tight turnover (under 2 hrs)
                        </p>
                        {activeTightTurnovers.map((tw) => (
                          <p
                            key={`${tw.otherBookingId}-${tw.direction}`}
                            className="ops-tabular leading-snug"
                          >
                            Only {formatTurnoverDetail(tw)}.
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

              <div>
                <label
                  htmlFor="booking-status"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Booking Status
                </label>
                <OpsSelect
                  id="booking-status"
                  value={status}
                  onChange={(val) => setStatus(val as BookingStatus)}
                  ariaLabel="Booking Status"
                  options={[
                    { value: 'pending', label: 'Pending (No Advance)' },
                    { value: 'confirmed', label: 'Confirmed' },
                    ...(booking
                      ? [{ value: 'cancelled', label: 'Cancelled' }]
                      : []),
                  ]}
                />
                {status === 'pending' && (
                  <p
                    className="mt-1.5 text-[12px] font-medium"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Dates will be held in light red on the calendar and
                    automatically confirmed once a payment is logged.
                  </p>
                )}
              </div>

              {/* Day Type Selector (Auto preview + Manual override + inline add) */}
              <div
                className="space-y-2.5 pt-3"
                style={{ borderTop: '1px solid var(--color-moss)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="booking-day-type"
                    className="text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Day Type
                  </label>
                  <div className="flex items-center gap-1.5">
                    {dayTypeManual && (
                      <button
                        type="button"
                        onClick={() => {
                          setDayTypeManual(false);
                          setManualDayTypeId('');
                        }}
                        className="rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--color-sage)',
                          borderColor: 'var(--color-moss)',
                          color: 'var(--color-forest-ink)',
                        }}
                      >
                        Reset to Auto
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowManageDayTypes(true)}
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--color-bone)',
                        borderColor: 'var(--color-moss)',
                        color: 'var(--color-forest-ink)',
                      }}
                    >
                      <Pencil size={11} strokeWidth={2.2} aria-hidden="true" />
                      Edit Day Types
                    </button>
                  </div>
                </div>

                {/* Live Automatic / Manual Preview Pill */}
                <div className="flex flex-wrap items-center gap-2">
                  {!dayTypeManual ? (
                    <span
                      className={
                        previewAutoDayType?.slug === 'holiday'
                          ? 'ops-pill ops-pill--peach'
                          : previewAutoDayType &&
                              previewAutoDayType.slug !== 'working_day'
                            ? 'ops-pill ops-pill--sky'
                            : 'ops-pill'
                      }
                      style={
                        !previewAutoDayType ||
                        previewAutoDayType.slug === 'working_day'
                          ? {
                              backgroundColor: 'var(--color-bone)',
                              border: '1px solid var(--color-moss)',
                              color: 'var(--color-charcoal)',
                            }
                          : undefined
                      }
                    >
                      {previewAutoDayType
                        ? `Auto: ${previewAutoDayType.name}${matchingSpecialDay ? ' (Special Day)' : ''}`
                        : booking?.day_type
                          ? `Auto: ${booking.day_type.name}`
                          : 'Auto (select check-in date)'}
                    </span>
                  ) : (
                    <span className="ops-pill ops-pill--sky">
                      Manual:{' '}
                      {dayTypes.find((dt) => dt.id === manualDayTypeId)?.name ??
                        booking?.day_type?.name ??
                        'Custom'}
                    </span>
                  )}
                </div>

                <OpsSelect
                  id="booking-day-type"
                  value={dayTypeManual ? manualDayTypeId : ''}
                  onChange={(nextId) => {
                    if (!nextId) {
                      setDayTypeManual(false);
                      setManualDayTypeId('');
                    } else {
                      setDayTypeManual(true);
                      setManualDayTypeId(nextId);
                    }
                  }}
                  ariaLabel="Day Type"
                  options={[
                    {
                      value: '',
                      label: previewAutoDayType
                        ? `Automatic (${previewAutoDayType.name})`
                        : 'Automatic (by check-in date)',
                    },
                    ...dayTypes.map((dt) => ({
                      value: dt.id,
                      label: dt.name,
                    })),
                  ]}
                />
              </div>
            </div>

            {/* Section 2: Guest Info */}
            <div className="ops-card space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2
                  className="text-[13px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Guest Info
                </h2>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {linkedContactResourceName && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--color-sage)',
                        borderColor: 'var(--color-moss)',
                        color: 'var(--color-forest-ink)',
                      }}
                    >
                      <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                      Google Linked
                      {!selectedCustomerId && (
                        <button
                          type="button"
                          onClick={() => {
                            setLinkedContactResourceName(null);
                            setLegacyGoogleContactName(null);
                            setLegacyPropertyCodes('');
                            setLegacyCheckInDates('');
                            setLegacySnapshotCaptured(false);
                            setLegacyDirty(false);
                            setShowLegacyHistory(false);
                          }}
                          aria-label="Unlink Google Contact"
                          className="ml-0.5 inline-flex items-center border-0 bg-transparent p-0 cursor-pointer"
                          style={{ color: 'var(--color-forest-ink)' }}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  )}
                  {selectedCustomerId && (
                    <button
                      type="button"
                      onClick={handleClearSelectedCustomer}
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--color-sage)',
                        borderColor: 'var(--color-moss)',
                        color: 'var(--color-forest-ink)',
                      }}
                    >
                      <UserCheck size={12} aria-hidden="true" />
                      Repeat Guest
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* 6. Unified Guest + Google Contacts Lookup */}
              <div className="space-y-2">
                <label
                  htmlFor="customer-lookup"
                  className="block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Find Guest or Google Contact (Name or Phone)
                </label>
                <div className="relative">
                  <Search
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--color-graphite)' }}
                  />
                  <input
                    id="customer-lookup"
                    type="search"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Search past guests or Google Contacts..."
                    className="ops-input pl-10"
                    style={{ borderRadius: 'var(--radius-search)' }}
                  />
                </div>

                {(searchingCustomers || searchingGoogle) && (
                  <p
                    className="text-[12px] font-medium"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    {searchingCustomers
                      ? 'Searching guests & Google Contacts...'
                      : 'Searching Google Contacts...'}
                  </p>
                )}

                {(customerResults.length > 0 ||
                  visibleGoogleResults.length > 0) && (
                  <ul
                    className="divide-y rounded-[16px] border overflow-hidden m-0 p-0 list-none"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      borderColor: 'var(--color-moss)',
                    }}
                  >
                    {customerResults.map((cust) => (
                      <li
                        key={`db-${cust.id}`}
                        style={{ borderColor: 'var(--color-moss)' }}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectCustomer(cust)}
                          className="flex w-full items-center justify-between gap-2 border-0 bg-transparent px-3.5 py-2.5 text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p
                              className="truncate text-[14px] font-semibold"
                              style={{ color: 'var(--color-charcoal)' }}
                            >
                              {cust.guest_name}
                            </p>
                            <p
                              className="ops-tabular truncate text-[12px]"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              {cust.phone}
                              {cust.company_name
                                ? ` · ${cust.company_name}`
                                : ''}
                            </p>
                          </div>
                          <span className="ops-pill ops-pill--sage shrink-0">
                            Past Guest
                          </span>
                        </button>
                      </li>
                    ))}

                    {visibleGoogleResults.map((contact) => {
                      const selectable = Boolean(contact.phone);
                      return (
                        <li
                          key={`gc-${contact.resourceName}`}
                          style={{ borderColor: 'var(--color-moss)' }}
                        >
                          <button
                            type="button"
                            disabled={!selectable}
                            onClick={() => handleSelectGoogleContact(contact)}
                            className="flex w-full items-center justify-between gap-2 border-0 bg-transparent px-3.5 py-2.5 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <div className="min-w-0">
                              <p
                                className="truncate text-[14px] font-semibold"
                                style={{ color: 'var(--color-charcoal)' }}
                              >
                                {contact.displayName}
                              </p>
                              <p
                                className="ops-tabular truncate text-[12px]"
                                style={{ color: 'var(--color-graphite)' }}
                              >
                                {contact.phone ?? 'No phone number'}
                              </p>
                            </div>
                            <span className="ops-pill ops-pill--sky shrink-0">
                              Google
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {!searchingCustomers &&
                  !searchingGoogle &&
                  customerQuery.trim().length >= 2 &&
                  customerResults.length === 0 &&
                  visibleGoogleResults.length === 0 &&
                  !googleSearchError && (
                    <p
                      className="text-[12px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      No matching guests or Google Contacts found.
                    </p>
                  )}

                {googleSearchError && customerQuery.trim().length >= 2 && (
                  <p
                    className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--color-peach)',
                      color: 'var(--color-charcoal)',
                    }}
                  >
                    Google Contacts unavailable ({googleSearchError}) — showing
                    saved guests only.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="guest-name"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Guest Name
                </label>
                <input
                  id="guest-name"
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Full name"
                  className="ops-input"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="guest-phone"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Guest Phone (International Format)
                </label>
                <input
                  id="guest-phone"
                  type="tel"
                  inputMode="tel"
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  onBlur={() => {
                    const normalized = normalizePhoneE164(guestPhone);
                    if (normalized) setGuestPhone(normalized);
                  }}
                  placeholder="+971501234567"
                  className="ops-input ops-tabular"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="guest-company"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Company Name (Optional)
                </label>
                <input
                  id="guest-company"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="For corporate bookings"
                  className="ops-input"
                />
              </div>

              {/* Pre-App Legacy Contact History (shown when linked or legacy data exists) */}
              {(linkedContactResourceName ||
                legacyGoogleContactName ||
                legacyPropertyCodes.trim() ||
                legacyCheckInDates.trim()) && (
                <div
                  className="rounded-[16px] border p-3 space-y-3"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor: 'var(--color-moss)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowLegacyHistory((prev) => !prev)}
                    aria-expanded={showLegacyHistory}
                    className="flex w-full items-center justify-between gap-2 border-0 bg-transparent p-0 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p
                        className="text-[12px] font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        Legacy Contact History (Pre-App)
                      </p>
                      <p
                        className="ops-tabular truncate text-[12px]"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {legacyPropertyCodes.trim() || legacyCheckInDates.trim()
                          ? [
                              legacyPropertyCodes.trim(),
                              legacyCheckInDates.trim(),
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'No pre-app codes or dates'}
                      </p>
                    </div>
                    <span
                      className="shrink-0"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {showLegacyHistory ? (
                        <ChevronUp size={16} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={16} aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  {showLegacyHistory && (
                    <div className="space-y-3 pt-1">
                      {legacyGoogleContactName && (
                        <p
                          className="rounded-[12px] border px-3 py-2 text-[12px] font-medium break-words"
                          style={{
                            backgroundColor: 'var(--color-white)',
                            borderColor: 'var(--color-moss)',
                            color: 'var(--color-graphite)',
                          }}
                        >
                          Original Google Contact:{' '}
                          <span style={{ color: 'var(--color-charcoal)' }}>
                            {legacyGoogleContactName}
                          </span>
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="legacy-property-codes"
                            className="mb-1 block text-[12px] font-semibold"
                            style={{ color: 'var(--color-graphite)' }}
                          >
                            Legacy Codes
                          </label>
                          <input
                            id="legacy-property-codes"
                            type="text"
                            value={legacyPropertyCodes}
                            onChange={(e) => {
                              setLegacyPropertyCodes(
                                e.target.value
                                  .toUpperCase()
                                  .replace(/[^A-Z0-9\s]/g, '')
                              );
                              setLegacySnapshotCaptured(true);
                              setLegacyDirty(true);
                            }}
                            placeholder="e.g. C Q"
                            autoCapitalize="characters"
                            autoCorrect="off"
                            spellCheck={false}
                            className="ops-input ops-tabular"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="legacy-check-in-dates"
                            className="mb-1 block text-[12px] font-semibold"
                            style={{ color: 'var(--color-graphite)' }}
                          >
                            Legacy Dates
                          </label>
                          <input
                            id="legacy-check-in-dates"
                            type="text"
                            value={legacyCheckInDates}
                            onChange={(e) => {
                              setLegacyCheckInDates(e.target.value);
                              setLegacySnapshotCaptured(true);
                              setLegacyDirty(true);
                            }}
                            placeholder="e.g. Oct19 Oct18"
                            autoCorrect="off"
                            spellCheck={false}
                            className="ops-input ops-tabular"
                          />
                        </div>
                      </div>

                      <p
                        className="text-[11px] leading-snug"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        Appended after app bookings in Google Contacts. Original
                        name is also backed up in Google Contact Notes.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* 7. Number of Persons */}
              <div>
                <label
                  htmlFor="booking-persons"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Number of Persons
                </label>
                <input
                  id="booking-persons"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={numPersons}
                  onChange={(e) => setNumPersons(e.target.value)}
                  className="ops-input ops-tabular"
                  required
                />
              </div>
            </div>

            {/* Section 3: Pricing */}
            <div className="ops-card space-y-4">
              <h2
                className="text-[13px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--color-graphite)' }}
              >
                Pricing
              </h2>

              {/* 8. Customer Amount */}
              <div>
                <label
                  htmlFor="customer-amount"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Customer Amount (AED)
                </label>
                <input
                  id="customer-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={customerAmount}
                  onChange={(e) => setCustomerAmount(e.target.value)}
                  placeholder="0.00"
                  className="ops-input ops-tabular"
                  required
                />
              </div>

              {/* 9. Final Amount Medium */}
              <div>
                <label
                  htmlFor="final-amount-medium"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Final Amount Medium
                </label>
                <OpsSelect
                  id="final-amount-medium"
                  value={finalAmountMedium}
                  onChange={setFinalAmountMedium}
                  ariaLabel="Final Amount Medium"
                  options={FINAL_AMOUNT_MEDIUMS.map((medium) => ({
                    value: medium,
                    label: medium,
                  }))}
                />
              </div>

              {/* 10. Extra Expenses */}
              <div
                className="space-y-4 pt-4"
                style={{ borderTop: '1px solid var(--color-moss)' }}
              >
                <div>
                  <label
                    htmlFor="extra-expense"
                    className="mb-1.5 block text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Extra Expense (AED){' '}
                    <span className="font-normal opacity-75">(optional)</span>
                  </label>
                  <input
                    id="extra-expense"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={extraExpense}
                    onChange={(e) => setExtraExpense(e.target.value)}
                    placeholder="0.00"
                    className="ops-input ops-tabular"
                  />
                </div>

                <div>
                  <label
                    htmlFor="extra-expense-description"
                    className="mb-1.5 block text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Expense Description{' '}
                    <span className="font-normal opacity-75">(optional)</span>
                  </label>
                  <textarea
                    id="extra-expense-description"
                    rows={2}
                    value={extraExpenseDescription}
                    onChange={(e) => setExtraExpenseDescription(e.target.value)}
                    placeholder="e.g., Extra firewood, BBQ setup, late checkout fee..."
                    className="ops-input"
                    style={{ minHeight: '72px', paddingTop: '12px', paddingBottom: '12px' }}
                  />
                </div>
              </div>

              {/* 11. Refundable Security Deposit */}
              <div
                className="space-y-1.5 pt-4"
                style={{ borderTop: '1px solid var(--color-moss)' }}
              >
                <label
                  htmlFor="security-deposit"
                  className="block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Refundable Security Deposit (AED)
                </label>
                <input
                  id="security-deposit"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  value={securityDeposit}
                  onChange={(e) => setSecurityDeposit(e.target.value)}
                  placeholder="500"
                  className="ops-input ops-tabular"
                />
                <p
                  className="text-[11.5px]"
                  style={{ color: 'var(--color-graphite)', opacity: 0.85 }}
                >
                  Default AED 500 (e.g. AED 1,000 for larger properties). Collected at check-in, refunded on check-out.
                </p>
              </div>
            </div>

            {/* Entry Form & Emirates ID Verification Card (saved bookings) */}
            {booking && (
              <BookingEntryFormCard
                booking={booking}
                onConfirmationUpdated={(updated: BookingConfirmationRecord) => {
                  const next = { ...booking, confirmation: updated };
                  setBooking(next);
                  onBookingSaved(next);
                }}
              />
            )}

            {/* CEO-Only Owner Amount & Live Profit Card (NEVER rendered or queried for staff) */}
            {isCeo && (() => {
              const isCancelledStatus = status === 'cancelled';
              const parsedCust = Number(customerAmount) || 0;
              const parsedExp = Number(extraExpense) || 0;
              const trimmedOwner = ownerAmountInput.trim();
              const parsedOwner =
                trimmedOwner !== '' &&
                Number.isFinite(Number(trimmedOwner)) &&
                Number(trimmedOwner) >= 0
                  ? Number(trimmedOwner)
                  : null;
              const liveNetProfit = isCancelledStatus
                ? totalPaid - (parsedOwner ?? 0) - parsedExp
                : parsedOwner !== null
                  ? parsedCust - parsedOwner - parsedExp
                  : null;
              const ownerAmountChanged =
                parsedOwner !== null && parsedOwner !== savedOwnerAmount;
              const isShowingOwnerDefault =
                savedOwnerAmount === null &&
                !ownerAmountDirty &&
                ownerAmountDefault !== null &&
                trimmedOwner === String(ownerAmountDefault.amount);

              return (
                <div
                  className="rounded-[20px] border p-4 space-y-3.5"
                  style={{
                    backgroundColor: 'var(--color-forest-ink)',
                    borderColor: 'var(--color-forest-ink)',
                    color: 'var(--color-bone)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[13px] font-semibold uppercase tracking-wide">
                      Owner Amount &amp; Profit
                    </h2>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: 'rgba(241, 239, 223, 0.14)',
                        color: 'var(--color-vivid-lime)',
                      }}
                    >
                      CEO Only
                    </span>
                  </div>

                  {ownerAmountError && (
                    <div
                      role="alert"
                      className="rounded-[14px] px-3.5 py-2.5 text-[12px] font-medium"
                      style={{
                        backgroundColor: 'var(--color-terracotta)',
                        color: 'var(--color-deep-rust)',
                      }}
                    >
                      {ownerAmountError}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="ceo-owner-amount"
                      className="mb-1.5 block text-[12px] font-semibold"
                      style={{ color: 'var(--color-bone)', opacity: 0.9 }}
                    >
                      Owner Amount (AED)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="ceo-owner-amount"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={ownerAmountInput}
                        onChange={(e) => {
                          setOwnerAmountInput(e.target.value);
                          setOwnerAmountDirty(true);
                          setOwnerAmountError(null);
                        }}
                        placeholder={
                          loadingOwnerAmount
                            ? 'Loading...'
                            : isCancelledStatus
                              ? '0 (optional on cancelled)'
                              : 'Enter owner payout'
                        }
                        disabled={loadingOwnerAmount || savingOwnerAmount}
                        className="ops-input ops-tabular flex-1"
                      />
                      {booking?.id && (
                        <button
                          type="button"
                          onClick={() => void handleQuickSaveOwnerAmount()}
                          disabled={
                            loadingOwnerAmount ||
                            savingOwnerAmount ||
                            parsedOwner === null ||
                            !ownerAmountChanged
                          }
                          className="shrink-0 min-h-[48px] rounded-full border px-4 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--color-bone)',
                            borderColor: 'var(--color-moss)',
                            color: 'var(--color-forest-ink)',
                          }}
                        >
                          {savingOwnerAmount ? 'Saving...' : 'Save Owner'}
                        </button>
                      )}
                    </div>
                    {isShowingOwnerDefault && ownerAmountDefault && (
                      <div
                        className="mt-2 rounded-[12px] border px-3 py-2 text-[12px] font-medium space-y-0.5"
                        style={
                          ownerAmountDefault.isFallback
                            ? {
                                backgroundColor: 'var(--color-peach)',
                                borderColor: '#d9a66c',
                                color: 'var(--color-charcoal)',
                              }
                            : {
                                backgroundColor: 'rgba(241, 239, 223, 0.1)',
                                borderColor: 'rgba(195, 205, 167, 0.3)',
                                color: 'var(--color-bone)',
                              }
                        }
                      >
                        <p
                          className="font-semibold"
                          style={
                            ownerAmountDefault.isFallback
                              ? { color: 'var(--color-charcoal)' }
                              : { color: 'var(--color-vivid-lime)' }
                          }
                        >
                          {ownerAmountDefault.label}
                        </p>
                        <p
                          className="text-[11px]"
                          style={
                            ownerAmountDefault.isFallback
                              ? { color: 'var(--color-charcoal)', opacity: 0.85 }
                              : { color: 'var(--color-bone)', opacity: 0.82 }
                          }
                        >
                          {booking?.id
                            ? 'Not saved yet — tap Save Owner or edit to confirm.'
                            : 'Not saved yet — edit to save with this booking, or confirm after creating.'}
                        </p>
                      </div>
                    )}
                    {isCancelledStatus && (
                      <p
                        className="mt-1.5 text-[11px]"
                        style={{ color: 'var(--color-bone)', opacity: 0.78 }}
                      >
                        Owner amount is optional on cancelled bookings (AED 0 if not owed).
                      </p>
                    )}
                  </div>

                  <div
                    className="rounded-[16px] p-3.5 space-y-2"
                    style={{ backgroundColor: 'rgba(241, 239, 223, 0.1)' }}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className="text-[12px] font-semibold uppercase tracking-wide"
                        style={{ opacity: 0.85 }}
                      >
                        {isCancelledStatus ? 'Net Cancellation Profit' : 'Net Profit'}
                      </span>
                      <span
                        className="ops-kpi-figure ops-tabular"
                        style={{ color: 'var(--color-vivid-lime)' }}
                      >
                        {liveNetProfit !== null
                          ? formatAed(liveNetProfit)
                          : '—'}
                      </span>
                    </div>

                    <p
                      className="ops-tabular text-[12px]"
                      style={{ opacity: 0.85 }}
                    >
                      {isCancelledStatus
                        ? `Retained ${formatAed(totalPaid)} − ${formatAed(parsedOwner ?? 0)} − ${formatAed(parsedExp)}`
                        : liveNetProfit !== null
                          ? `${formatAed(parsedCust)} − ${formatAed(parsedOwner ?? 0)} − ${formatAed(parsedExp)}`
                          : 'Enter owner amount to preview net profit'}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Danger Zone (Edit mode only) */}
            {booking && (
              <div className="ops-card space-y-2.5">
                <p
                  className="text-[12px] font-medium"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Permanently delete this booking and its logged payments.
                </p>
                <button
                  type="button"
                  disabled={saving || deletingBooking}
                  onClick={() => void handleOpenDeleteModal()}
                  className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full text-[14px] font-semibold disabled:opacity-50"
                  style={{
                    borderRadius: 'var(--radius-pill)',
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                    border: '1px solid var(--color-deep-rust)',
                  }}
                >
                  <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  Delete Booking
                </button>
              </div>
            )}

          </form>
        )}
        {(isDesktop || activeTab === 'payments') && (
          /* Tab 2 — Payments (side-by-side right column on ≥1024px) */
          <div className={`space-y-4 ${isDesktop ? 'col-span-5 sticky top-4' : ''}`}>
            {isDesktop && (
              <div className="flex items-center justify-between gap-2 px-1">
                <h2
                  className="text-[13px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Payments{booking ? ` (${booking.payments.length})` : ''}
                </h2>
              </div>
            )}
            {!booking ? (
              <div className="ops-card space-y-3">
                <h2
                  className="text-[16px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  Save booking details first
                </h2>
                <p
                  className="text-[14px] leading-relaxed"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  An atomic Booking ID is assigned when the booking details are
                  saved. Save details now to immediately record an advance or
                  final payment.
                </p>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving || hasAnyConflict || !timeWindowValid}
                    onClick={() => void handleSaveAndOpenPayment()}
                    className="ops-btn-primary w-full"
                  >
                    {saving ? 'Saving Booking...' : 'Save & Add Payment'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('details')}
                    className="ops-btn-secondary w-full"
                  >
                    Review Details
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Pinned Payment Summary Tile */}
                {booking.status === 'cancelled' ? (
                  <div
                    className="ops-animate-fade-in rounded-[20px] border p-4 space-y-3 transition-colors duration-250"
                    style={{
                      backgroundColor:
                        paymentSummary.totalPaid < 0
                          ? 'var(--color-terracotta)'
                          : paymentSummary.totalPaid > 0
                            ? 'var(--color-peach)'
                            : 'var(--color-bone)',
                      borderColor: 'var(--color-moss)',
                      color:
                        paymentSummary.totalPaid < 0
                          ? 'var(--color-deep-rust)'
                          : 'var(--color-charcoal)',
                    }}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wide">
                        {paymentSummary.totalPaid > 0
                          ? 'Retained Amount'
                          : paymentSummary.totalPaid < 0
                            ? 'Net Refunded'
                            : paymentSummary.hasRefunds
                              ? 'Fully Refunded'
                              : 'Cancelled · No Payments'}
                      </span>
                      <span className="ops-kpi-figure ops-tabular">
                        {formatAed(paymentSummary.totalPaid)}
                      </span>
                    </div>

                    <hr
                      className="border-0 h-px m-0"
                      style={{ backgroundColor: 'var(--color-moss)' }}
                    />

                    <div className="grid grid-cols-2 gap-3 text-[13px]">
                      <div>
                        <span
                          className="block text-[11px] font-semibold"
                          style={{ opacity: 0.8 }}
                        >
                          Collected
                        </span>
                        <span className="ops-tabular font-semibold">
                          {formatAed(paymentSummary.totalCollected)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span
                          className="block text-[11px] font-semibold"
                          style={{ opacity: 0.8 }}
                        >
                          Refunded
                        </span>
                        <span className="ops-tabular font-semibold">
                          {formatAed(paymentSummary.totalRefunded)}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="ops-animate-fade-in rounded-[20px] border p-4 space-y-3 transition-colors duration-250"
                    style={{
                      backgroundColor: isPaidInFull
                        ? 'var(--color-sage)'
                        : 'var(--color-peach)',
                      borderColor: 'var(--color-moss)',
                      color: isPaidInFull
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-charcoal)',
                    }}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wide">
                        Pending Balance
                      </span>
                      <span className="ops-kpi-figure ops-tabular">
                        {formatAed(Math.max(0, pendingBalance))}
                      </span>
                    </div>

                    <hr
                      className="border-0 h-px m-0"
                      style={{ backgroundColor: 'var(--color-moss)' }}
                    />

                    <div className="grid grid-cols-2 gap-3 text-[13px]">
                      <div>
                        <span
                          className="block text-[11px] font-semibold"
                          style={{ opacity: 0.8 }}
                        >
                          Customer Amount
                        </span>
                        <span className="ops-tabular font-semibold">
                          {formatAed(booking.customer_amount)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span
                          className="block text-[11px] font-semibold"
                          style={{ opacity: 0.8 }}
                        >
                          Total Paid
                        </span>
                        <span className="ops-tabular font-semibold">
                          {formatAed(totalPaid)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowAddPaymentDrawer(true)}
                  className="ops-btn-primary w-full"
                >
                  <Plus
                    size={18}
                    strokeWidth={2.2}
                    style={{ color: 'var(--color-vivid-lime)' }}
                    aria-hidden="true"
                  />
                  {booking.status === 'cancelled'
                    ? 'Record Refund / Payment'
                    : 'Add Payment'}
                </button>

                {/* Chronological Payments List */}
                <div className="space-y-2.5">
                  <h2
                    className="text-[13px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Payment History
                  </h2>

                  {booking.payments.length === 0 ? (
                    <div className="ops-card text-center py-6">
                      <p
                        className="text-[14px] font-medium"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        No payments logged yet.
                      </p>
                    </div>
                  ) : (
                    <div className="ops-card p-0 overflow-hidden divide-y">
                      {booking.payments.map((payment) => {
                        const isRefund =
                          payment.payment_type === 'refund' ||
                          payment.amount < 0;

                        return (
                          <div
                            key={payment.id}
                            className="p-4 space-y-2"
                            style={{ borderColor: 'var(--color-moss)' }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="ops-tabular text-[16px] font-semibold"
                                style={{
                                  color: isRefund
                                    ? 'var(--color-deep-rust)'
                                    : 'var(--color-charcoal)',
                                }}
                              >
                                {formatAed(payment.amount)}
                              </span>

                              <div className="flex items-center gap-1.5">
                                <span
                                  className={
                                    isRefund
                                      ? 'ops-pill ops-pill--terracotta'
                                      : payment.payment_type === 'advance'
                                        ? 'ops-pill ops-pill--peach'
                                        : 'ops-pill ops-pill--sage'
                                  }
                                >
                                  {isRefund
                                    ? 'Refund'
                                    : payment.payment_type === 'advance'
                                      ? 'Advance'
                                      : 'Normal'}
                                </span>
                                <span
                                  className={
                                    payment.payment_medium === 'bank_transfer'
                                      ? 'ops-pill ops-pill--sky'
                                      : 'ops-pill ops-pill--sage'
                                  }
                                >
                                  {payment.payment_medium === 'bank_transfer'
                                    ? payment.bank_account || 'Bank Transfer'
                                    : 'Cash'}
                                </span>
                              </div>
                            </div>

                            <div
                              className="flex items-center justify-between gap-2 text-[12px] font-medium"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              <span className="ops-tabular">
                                {formatPaymentTimestamp(payment.paid_at)}
                              </span>
                              <span>
                                {payment.recorded_by_name || 'Operations Staff'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        </div>
        </div>
      </div>

      {/* Pinned Save Booking Footer (Details Tab, always visible on ≥1024px) */}
      {(isDesktop || activeTab === 'details') && (
        <div
          className="shrink-0 border-t px-4 md:px-6 pt-2.5"
          style={{
            backgroundColor: 'var(--color-bone)',
            borderColor: 'var(--color-moss)',
            paddingBottom: isDesktop
              ? '16px'
              : isKeyboardOpen
                ? '10px'
                : 'max(16px, var(--safe-bottom))',
          }}
        >
          <div className="mx-auto max-w-[430px] md:max-w-none lg:flex lg:items-center lg:justify-end">
            <button
              type="submit"
              form="booking-details-form"
              disabled={saving || hasAnyConflict || !timeWindowValid}
              className="ops-btn-primary w-full lg:w-auto lg:min-w-[220px]"
            >
              {saving
                ? 'Saving Booking...'
                : booking
                  ? 'Save Changes'
                  : 'Save Booking'}
            </button>
          </div>
        </div>
      )}
          </>
        )}
      </FullScreenSheet>

      {showCalendarSheet && selectedProperty && (
        <AvailabilityCalendarSheet
          propertyName={selectedProperty.name}
          propertyCode={selectedProperty.property_code}
          selectedDate={checkInDate}
          checkInTime={checkInTime}
          checkOutTime={checkOutTime}
          numDays={effectiveNumDays}
          propertyBookings={propertyBookings}
          propertyBlocks={propertyBlocks}
          loading={loadingAvailability}
          loadError={availabilityError}
          excludeBookingId={booking?.id ?? null}
          onRetryLoad={reloadAvailability}
          onSelectDate={(isoDate) => {
            setCheckInDate(isoDate);
            setShowCalendarSheet(false);
            setError(null);
          }}
          onClose={() => setShowCalendarSheet(false)}
        />
      )}

      {showAddPaymentDrawer && booking && (
        <AddPaymentDrawer
          bookingId={booking.id}
          bookingCode={booking.booking_code}
          pendingBalance={pendingBalance}
          bookingStatus={booking.status}
          totalPaid={paymentSummary.totalPaid}
          recordedBy={currentUserId}
          onClose={() => setShowAddPaymentDrawer(false)}
          onSavePayment={handleAddPayment}
        />
      )}

      {showManageDayTypes && (
        <ManageDayTypesSheet
          dayTypes={dayTypes}
          onDayTypesChanged={handleDayTypesChanged}
          onClose={() => setShowManageDayTypes(false)}
        />
      )}

      {showDeleteModal &&
        booking &&
        createPortal(
          <div
            className="fixed inset-0 flex items-end justify-center p-4 sm:items-center"
            style={{ zIndex: 60, backgroundColor: 'rgba(33, 37, 41, 0.45)' }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Delete Booking"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                handleCloseDeleteModal();
              }
            }}
          >
          <div className="ops-card w-full max-w-[400px] space-y-4">
            <div className="space-y-1.5">
              <h3 className="ops-screen-title text-[24px]">Delete Booking?</h3>
              <p
                className="text-[14px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                <span
                  className="ops-tabular font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  #{booking.booking_code}
                </span>{' '}
                ·{' '}
                <strong style={{ color: 'var(--color-charcoal)' }}>
                  {guestName.trim() ||
                    booking.customer?.guest_name ||
                    'Guest'}
                </strong>
              </p>
              <p
                className="ops-tabular text-[13px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                {selectedProperty?.name ??
                  booking.property?.name ??
                  'Deleted Property'}{' '}
                ·{' '}
                {booking.num_days === 0.5
                  ? formatShortDate(booking.check_in_date)
                  : `${formatShortDate(booking.check_in_date)} → ${formatShortDate(booking.check_out_date)}`}
              </p>
            </div>

            {checkingDelete ? (
              <p
                className="text-[13px] font-medium"
                style={{ color: 'var(--color-graphite)' }}
              >
                Checking booking status...
              </p>
            ) : deleteError ? (
              <div className="space-y-3">
                <div
                  role="alert"
                  className="rounded-[16px] px-3.5 py-2.5 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  {deleteError}
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={deletingBooking}
                    onClick={handleCloseDeleteModal}
                    className="ops-btn-secondary flex-1"
                  >
                    Close
                  </button>
                  {deleteStatus === null && (
                    <button
                      type="button"
                      onClick={() => void handleOpenDeleteModal()}
                      className="ops-btn-primary flex-1"
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            ) : deleteStatus && !deleteStatus.can_delete ? (
              <div className="space-y-3">
                <div
                  role="alert"
                  className="rounded-[16px] px-3.5 py-2.5 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  {deleteStatus.block_reason ||
                    'This booking is locked and cannot be deleted.'}
                </div>
                <button
                  type="button"
                  onClick={handleCloseDeleteModal}
                  className="ops-btn-secondary w-full"
                >
                  Close
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {booking.payments.length > 0 && (
                  <div
                    className="rounded-[16px] px-3.5 py-2.5 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--color-peach)',
                      color: 'var(--color-charcoal)',
                    }}
                  >
                    This booking has{' '}
                    <span className="ops-tabular font-semibold">
                      {booking.payments.length}
                    </span>{' '}
                    logged{' '}
                    {booking.payments.length === 1 ? 'payment' : 'payments'}{' '}
                    totaling{' '}
                    <span className="ops-tabular font-semibold">
                      {formatAed(booking.total_paid)}
                    </span>
                    . Deleting it will permanently remove those payment records.
                  </div>
                )}

                {isCeo && savedOwnerAmount !== null && (
                  <p
                    className="ops-tabular text-[13px] font-medium"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Its saved owner amount ({formatAed(savedOwnerAmount)}) will
                    also be removed.
                  </p>
                )}

                <p
                  className="text-[12px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Want to keep a record instead? Close this dialog and change
                  Booking Status to Cancelled.
                </p>

                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={deletingBooking}
                    onClick={handleCloseDeleteModal}
                    className="ops-btn-secondary flex-1"
                  >
                    Keep Booking
                  </button>
                  <button
                    type="button"
                    disabled={deletingBooking || !deleteStatus?.can_delete}
                    onClick={() => void handleConfirmDeleteBooking()}
                    className="min-h-[48px] flex-1 cursor-pointer rounded-full border-0 text-[14px] font-semibold disabled:opacity-50"
                    style={{
                      borderRadius: 'var(--radius-pill)',
                      backgroundColor: 'var(--color-deep-rust)',
                      color: 'var(--color-white)',
                    }}
                  >
                    {deletingBooking ? 'Deleting...' : 'Delete Booking'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
          document.body
        )}
    </>
  );
}
