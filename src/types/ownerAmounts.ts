import type {
  BookingStatus,
  DayTypeSummary,
  PropertyOption,
} from './bookings';

export interface OwnerRecord {
  id: string;
  name: string;
  created_at: string;
}

export interface PropertyInternalOwnerRecord {
  property_id: string;
  owner_id: string | null;
  owner_name: string;
}

export interface OwnerPayoutRecord {
  id: string;
  booking_id: string;
  owner_amount: number;
  updated_at: string;
}

export interface OwnerTransferBookingLink {
  id: string;
  transfer_id: string;
  booking_id: string;
  booking_code: string;
  allocated_amount: number;
  check_in_date?: string | null;
}

export interface OwnerPrepaidDateRecord {
  id: string;
  property_id: string;
  transfer_id: string;
  stay_date: string;
  allocated_amount: number;
  matched_booking_id: string | null;
  matched_booking_code: string | null;
  matched_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface OwnerPrepaidDateInput {
  stayDate: string;
  ownerAmount: number;
  notes?: string;
}

export interface OwnerTransferRecord {
  id: string;
  property_id: string;
  owner_id: string | null;
  amount_transferred: number;
  notes: string | null;
  created_at: string;
  recorded_by: string | null;
  bookings: OwnerTransferBookingLink[];
  prepaid_dates: OwnerPrepaidDateRecord[];
}

export type OwnerPayoutStatus = 'not_set' | 'unpaid' | 'paid';

export interface OwnerPendingBooking {
  id: string;
  booking_code: string;
  property_id: string;
  property_name: string;
  guest_name: string;
  company_name: string | null;
  check_in_date: string;
  check_out_date: string;
  num_days: number;
  status: BookingStatus;
  created_at: string;
  owner_amount: number | null;
  customer_amount: number;
  total_paid?: number;
  prepaid_covered_amount?: number;
  prepaid_covered_dates?: string[];
  day_type_id?: string | null;
  day_type_manual?: boolean;
  day_type?: DayTypeSummary | null;
}

export interface OwnerPropertyBooking extends OwnerPendingBooking {
  is_paid: boolean;
  payout_status: OwnerPayoutStatus;
  transfer_id: string | null;
}

export interface PropertyOwnerSummary {
  property: PropertyOption;
  ownerId: string | null;
  ownerName: string | null;
  pendingBookings: OwnerPendingBooking[];
  allBookings: OwnerPropertyBooking[];
  transfers: OwnerTransferRecord[];
  pendingCount: number;
  totalPendingAmount: number;
  totalPaidAmount: number;
  unallocatedCredit: number;
  prepaidDates: OwnerPrepaidDateRecord[];
  unmatchedPrepaidDates: OwnerPrepaidDateRecord[];
}

export interface OwnerAmountsDataset {
  properties: PropertyOption[];
  owners: OwnerRecord[];
  propertyInternals: PropertyInternalOwnerRecord[];
  nonCancelledBookings: Array<{
    id: string;
    booking_code: string;
    property_id: string;
    guest_name: string;
    company_name: string | null;
    check_in_date: string;
    check_out_date: string;
    num_days: number;
    status: BookingStatus;
    created_at: string;
    customer_amount: number;
    total_paid?: number;
    day_type_id?: string | null;
    day_type_manual?: boolean;
    day_type?: DayTypeSummary | null;
  }>;
  payouts: OwnerPayoutRecord[];
  transfers: OwnerTransferRecord[];
  prepaidDates: OwnerPrepaidDateRecord[];
}

export interface OwnerPaymentAllocationItem {
  bookingId: string;
  ownerAmount: number;
}

export interface CreateOwnerTransferInput {
  propertyId: string;
  ownerId: string | null;
  amountTransferred: number;
  notes: string;
  allocations: OwnerPaymentAllocationItem[];
  prepaidDates?: OwnerPrepaidDateInput[];
}

export interface MatchedPrepaidUpdate {
  id: string;
  booking_id: string;
  booking_code: string;
  matched_at: string;
}

export interface RecordOwnerPaymentResult {
  transfer: OwnerTransferRecord;
  payouts: OwnerPayoutRecord[];
  prepaidDates: OwnerPrepaidDateRecord[];
  matchedPrepaidUpdates: MatchedPrepaidUpdate[];
}
