export type UserRole = 'booking_manager' | 'ceo';

export interface UserProfile {
  id: string;
  full_name: string;
  role: UserRole;
  created_at: string;
}

export type AppTab =
  | 'bookings'
  | 'availability'
  | 'properties'
  | 'owner_amounts'
  | 'insights'
  | 'profile';
