import { supabase } from './supabase';
import type {
  LocationOption,
  PropertyFormPayload,
  PropertyRecord,
} from '../types/properties';

export const PROPERTY_IMAGES_BUCKET = 'property-images';

const PROPERTY_SELECT = `
  id,
  location_id,
  name,
  slug,
  subtitle,
  description,
  min_guests,
  max_guests,
  bedrooms,
  bathrooms,
  check_in,
  check_out,
  amenities,
  images,
  seo_title,
  seo_description,
  is_active,
  is_featured,
  size_category,
  property_code,
  created_at
`;

export function slugifyPropertyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizePropertyRow(row: Record<string, unknown>): PropertyRecord {
  return {
    id: String(row.id),
    location_id: row.location_id ? String(row.location_id) : null,
    name: String(row.name ?? ''),
    slug: String(row.slug ?? ''),
    subtitle: row.subtitle != null ? String(row.subtitle) : null,
    description: row.description != null ? String(row.description) : null,
    min_guests: typeof row.min_guests === 'number' ? row.min_guests : 1,
    max_guests: typeof row.max_guests === 'number' ? row.max_guests : 10,
    bedrooms: typeof row.bedrooms === 'number' ? row.bedrooms : 3,
    bathrooms: typeof row.bathrooms === 'number' ? row.bathrooms : 3,
    check_in: row.check_in != null ? String(row.check_in) : '3:00 PM',
    check_out: row.check_out != null ? String(row.check_out) : '12:00 PM',
    amenities: Array.isArray(row.amenities)
      ? row.amenities.map((item) => String(item))
      : [],
    images: Array.isArray(row.images)
      ? row.images.map((item) => String(item))
      : [],
    seo_title: row.seo_title != null ? String(row.seo_title) : null,
    seo_description:
      row.seo_description != null ? String(row.seo_description) : null,
    is_active: Boolean(row.is_active),
    is_featured: Boolean(row.is_featured),
    size_category: String(row.size_category ?? 'medium'),
    property_code:
      row.property_code != null ? String(row.property_code) : null,
    created_at: row.created_at != null ? String(row.created_at) : null,
  };
}

export async function fetchAllProperties(): Promise<PropertyRecord[]> {
  const { data, error } = await supabase
    .from('properties')
    .select(PROPERTY_SELECT)
    .order('name', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Failed to load properties.');
  }

  return ((data ?? []) as Record<string, unknown>[]).map(normalizePropertyRow);
}

export async function fetchLocations(): Promise<LocationOption[]> {
  const { data, error } = await supabase
    .from('locations')
    .select('id, name')
    .order('name', { ascending: true });

  if (error) {
    // Gracefully fall back if locations table is unavailable
    return [];
  }

  return ((data ?? []) as Array<{ id: string; name: string }>).map((row) => ({
    id: String(row.id),
    name: String(row.name),
  }));
}

export async function createProperty(
  payload: PropertyFormPayload
): Promise<PropertyRecord> {
  const { data, error } = await supabase
    .from('properties')
    .insert({
      location_id: payload.location_id || null,
      name: payload.name.trim(),
      slug: payload.slug.trim(),
      subtitle: payload.subtitle?.trim() || null,
      description: payload.description?.trim() || null,
      min_guests: payload.min_guests,
      max_guests: payload.max_guests,
      bedrooms: payload.bedrooms,
      bathrooms: payload.bathrooms,
      check_in: payload.check_in.trim() || '3:00 PM',
      check_out: payload.check_out.trim() || '12:00 PM',
      amenities: payload.amenities,
      images: payload.images,
      seo_title: payload.seo_title?.trim() || null,
      seo_description: payload.seo_description?.trim() || null,
      is_active: payload.is_active,
      is_featured: payload.is_featured,
      size_category: payload.size_category,
      property_code: payload.property_code?.trim().toUpperCase() || null,
    })
    .select(PROPERTY_SELECT)
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to create property.');
  }

  return normalizePropertyRow(data as Record<string, unknown>);
}

export async function updateProperty(
  id: string,
  payload: PropertyFormPayload
): Promise<PropertyRecord> {
  const { data, error } = await supabase
    .from('properties')
    .update({
      location_id: payload.location_id || null,
      name: payload.name.trim(),
      slug: payload.slug.trim(),
      subtitle: payload.subtitle?.trim() || null,
      description: payload.description?.trim() || null,
      min_guests: payload.min_guests,
      max_guests: payload.max_guests,
      bedrooms: payload.bedrooms,
      bathrooms: payload.bathrooms,
      check_in: payload.check_in.trim() || '3:00 PM',
      check_out: payload.check_out.trim() || '12:00 PM',
      amenities: payload.amenities,
      images: payload.images,
      seo_title: payload.seo_title?.trim() || null,
      seo_description: payload.seo_description?.trim() || null,
      is_active: payload.is_active,
      is_featured: payload.is_featured,
      size_category: payload.size_category,
      property_code: payload.property_code?.trim().toUpperCase() || null,
    })
    .eq('id', id)
    .select(PROPERTY_SELECT)
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to update property.');
  }

  return normalizePropertyRow(data as Record<string, unknown>);
}

export async function togglePropertyActive(
  id: string,
  isActive: boolean
): Promise<PropertyRecord> {
  const { data, error } = await supabase
    .from('properties')
    .update({ is_active: isActive })
    .eq('id', id)
    .select(PROPERTY_SELECT)
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to update property visibility.');
  }

  return normalizePropertyRow(data as Record<string, unknown>);
}

export async function countPropertyBookings(
  propertyId: string
): Promise<number> {
  const { count, error } = await supabase
    .from('bookings')
    .select('id', { count: 'exact', head: true })
    .eq('property_id', propertyId);

  if (error) {
    throw new Error(error.message || 'Failed to check linked bookings.');
  }

  return count ?? 0;
}

export async function deleteProperty(id: string): Promise<void> {
  const { error } = await supabase.from('properties').delete().eq('id', id);

  if (error) {
    throw new Error(error.message || 'Failed to delete property.');
  }
}

export async function uploadPropertyImage(
  file: File,
  folderHint: string
): Promise<string> {
  const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const safeFolder = slugifyPropertyName(folderHint) || 'property';
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const path = `${safeFolder}/${Date.now()}-${randomSuffix}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(PROPERTY_IMAGES_BUCKET)
    .upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (uploadError) {
    throw new Error(uploadError.message || 'Failed to upload image.');
  }

  const { data } = supabase.storage
    .from(PROPERTY_IMAGES_BUCKET)
    .getPublicUrl(path);

  return data.publicUrl;
}

export async function deletePropertyImage(publicUrl: string): Promise<void> {
  const marker = `/object/public/${PROPERTY_IMAGES_BUCKET}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return;

  const storagePath = decodeURIComponent(
    publicUrl.slice(idx + marker.length).split('?')[0]
  );
  if (!storagePath) return;

  await supabase.storage.from(PROPERTY_IMAGES_BUCKET).remove([storagePath]);
}
