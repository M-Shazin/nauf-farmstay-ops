export type BookingStatus = 'pending' | 'confirmed' | 'cancelled';
export type PaymentType = 'advance' | 'normal' | 'refund';
export type PaymentMedium = 'cash' | 'bank_transfer';
export type BookingFilter =
  | 'all'
  | 'pending'
  | 'pending_balance'
  | 'fully_paid'
  | 'cancelled';

export type DateRangePreset = 'today' | 'this_week' | 'this_month';
export type PaymentStatusFilter = 'all' | 'pending_balance' | 'fully_paid';
export type BookingSortBy =
  | 'check_in_desc'
  | 'check_in_asc'
  | 'booking_code_desc'
  | 'booking_code_asc'
  | 'amount_desc'
  | 'amount_asc'
  | 'upcoming'
  | 'pending_balance_desc'
  | 'pending_balance_asc';

export interface DayTypeSummary {
  id: string;
  slug: string;
  name: string;
  is_system: boolean;
}

export interface DayTypeRecord extends DayTypeSummary {
  sort_order: number;
  created_by: string | null;
  created_at: string;
}

export interface SpecialDayRecord {
  date: string;
  day_type_id: string;
  note: string | null;
  created_by: string | null;
  updated_at: string;
  day_type?: DayTypeRecord | null;
}

export interface DayTypeUsage {
  bookings_count: number;
  special_days_count: number;
}

export interface DeleteDayTypeResult {
  deleted_id: string;
  bookings_reset: number;
  special_days_deleted: number;
}

export type DayTypesMutationEvent =
  | { type: 'created'; dayType: DayTypeRecord }
  | { type: 'renamed'; dayType: DayTypeRecord }
  | {
      type: 'deleted';
      dayTypeId: string;
      bookingsReset: number;
      specialDaysDeleted: number;
    };

export type BulkDayTypeMode = 'unchanged' | 'set' | 'reset_auto';

export interface BulkUpdateBookingsInput {
  bookingIds: string[];
  dayTypeMode: BulkDayTypeMode;
  dayTypeId?: string | null;
  saveSpecialDays?: boolean;
  finalAmountMedium?: string | null;
}

export interface BulkUpdateBookingsResult {
  updated_count: number;
  special_days_saved: number;
}

export interface BookingFiltersState {
  selectedYear: number | 'all';
  datePreset: DateRangePreset | null;
  dateFrom: string;
  dateTo: string;
  propertyIds: string[];
  paymentStatus: PaymentStatusFilter;
  bookingStatuses: BookingStatus[];
  paymentMediums: string[];
  dayTypeIds: string[];
  sortBy: BookingSortBy;
}

export interface PropertyOption {
  id: string;
  name: string;
  property_code: string | null;
  is_active: boolean | null;
  check_in?: string | null;
  check_out?: string | null;
}

export interface CustomerRecord {
  id: string;
  guest_name: string;
  phone: string;
  company_name: string | null;
  google_contact_resource_name: string | null;
  legacy_google_contact_name: string | null;
  legacy_property_codes: string;
  legacy_check_in_dates: string;
  legacy_snapshot_captured: boolean;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  booking_id: string;
  amount: number;
  payment_type: PaymentType;
  payment_medium: PaymentMedium;
  bank_account: string | null;
  paid_at: string;
  recorded_by: string | null;
  recorded_by_name: string | null;
}

export interface BookingListItem {
  id: string;
  booking_code: string;
  customer_id: string;
  property_id: string | null;
  check_in_date: string;
  check_in_time: string;
  num_days: number;
  check_out_date: string;
  check_out_time: string;
  num_persons: number;
  customer_amount: number;
  final_amount_medium: string;
  extra_expense: number;
  extra_expense_description: string | null;
  status: BookingStatus;
  day_type_id: string;
  day_type_manual: boolean;
  day_type: DayTypeSummary | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  customer: CustomerRecord | null;
  property: PropertyOption | null;
  payments: PaymentRecord[];
  total_paid: number;
  pending_balance: number;
}

export interface PropertyBookingSlot {
  id: string;
  booking_code: string;
  property_id: string;
  check_in_date: string;
  check_in_time: string;
  check_out_date: string;
  check_out_time: string;
  num_days: number;
  status: BookingStatus;
  guest_name: string;
}

export interface PropertyBlockRecord {
  id: string;
  property_id: string;
  start_date: string;
  end_date: string;
  is_full_day: boolean;
  start_time: string;
  end_time: string;
  reason: string;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface CreatePropertyBlockInput {
  propertyId: string;
  startDate: string;
  endDate: string;
  isFullDay: boolean;
  startTime: string;
  endTime: string;
  reason: string;
  createdBy: string;
}

export type TightTurnoverDirection = 'before_checkin' | 'after_checkout';

export interface TightTurnoverWarning {
  direction: TightTurnoverDirection;
  gapMinutes: number;
  otherBookingId: string;
  otherBookingCode: string;
  otherGuestName: string;
  otherCheckInDate: string;
  otherCheckInTime: string;
  otherCheckOutDate: string;
  otherCheckOutTime: string;
}

export interface SaveBookingInput {
  bookingId?: string;
  customerId?: string | null;
  guestName: string;
  guestPhone: string;
  companyName: string;
  /** undefined = leave the customer's Google link untouched; string/null = set it */
  googleContactResourceName?: string | null;
  legacyGoogleContactName?: string | null;
  legacyPropertyCodes?: string;
  legacyCheckInDates?: string;
  legacySnapshotCaptured?: boolean;
  propertyId: string;
  checkInDate: string;
  checkInTime: string;
  numDays: number;
  checkOutDate: string;
  checkOutTime: string;
  numPersons: number;
  customerAmount: number;
  finalAmountMedium: string;
  extraExpense: number;
  extraExpenseDescription: string;
  status: BookingStatus;
  dayTypeManual?: boolean;
  dayTypeId?: string | null;
  createdBy: string;
}

export interface AddPaymentInput {
  bookingId: string;
  amount: number;
  paymentType: PaymentType;
  paymentMedium: PaymentMedium;
  bankAccount: string | null;
  recordedBy: string;
}

export interface BookingDeleteStatus {
  can_delete: boolean;
  block_reason: string | null;
}

export interface DeleteBookingResult {
  deleted_id: string;
  booking_code: string;
  customer_id: string;
  payments_deleted: number;
}
