export type SizeCategory = 'small' | 'medium' | 'large';

export interface LocationOption {
  id: string;
  name: string;
}

export interface PropertyRecord {
  id: string;
  location_id: string | null;
  name: string;
  slug: string;
  subtitle: string | null;
  description: string | null;
  min_guests: number | null;
  max_guests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  check_in: string | null;
  check_out: string | null;
  amenities: string[];
  images: string[];
  seo_title: string | null;
  seo_description: string | null;
  is_active: boolean;
  is_featured: boolean;
  size_category: string;
  property_code: string | null;
  created_at: string | null;
}

export interface PropertyFormPayload {
  location_id: string | null;
  name: string;
  slug: string;
  subtitle: string | null;
  description: string | null;
  min_guests: number;
  max_guests: number;
  bedrooms: number;
  bathrooms: number;
  check_in: string;
  check_out: string;
  amenities: string[];
  images: string[];
  seo_title: string | null;
  seo_description: string | null;
  is_active: boolean;
  is_featured: boolean;
  size_category: SizeCategory;
  property_code: string | null;
}
