import { useEffect, useRef, useState } from 'react';
import { OpsSelect } from './OpsSelect';
import { FullScreenSheet } from './ViewportSheet';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  createProperty,
  deletePropertyImage,
  slugifyPropertyName,
  updateProperty,
  uploadPropertyImage,
} from '../lib/properties';
import type {
  LocationOption,
  PropertyFormPayload,
  PropertyRecord,
  SizeCategory,
} from '../types/properties';

interface PropertyFormSheetProps {
  open: boolean;
  property: PropertyRecord | null;
  locations: LocationOption[];
  onClose: () => void;
  onSaved: (saved: PropertyRecord, isNew: boolean) => void;
}

const SIZE_CATEGORIES: Array<{ value: SizeCategory; label: string }> = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

const COMMON_AMENITIES = [
  'Swimming Pool',
  'BBQ Area',
  'Wi-Fi',
  'Air Conditioning',
  'Kids Play Area',
  'Parking',
  'Kitchen',
  'Outdoor Seating',
  'Bonfire Pit',
  'Indoor Games',
];

export function PropertyFormSheet({
  open,
  property,
  locations,
  onClose,
  onSaved,
}: PropertyFormSheetProps) {
  const isEditing = Boolean(property);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [propertyCode, setPropertyCode] = useState('');
  const [locationId, setLocationId] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [sizeCategory, setSizeCategory] = useState<SizeCategory>('medium');
  const [minGuests, setMinGuests] = useState('1');
  const [maxGuests, setMaxGuests] = useState('10');
  const [bedrooms, setBedrooms] = useState('3');
  const [bathrooms, setBathrooms] = useState('3');
  const [checkIn, setCheckIn] = useState('3:00 PM');
  const [checkOut, setCheckOut] = useState('12:00 PM');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [amenityInput, setAmenityInput] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(false);
  const [isFeatured, setIsFeatured] = useState(false);
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [showSeo, setShowSeo] = useState(false);

  const [uploadingImages, setUploadingImages] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    if (property) {
      setName(property.name);
      setSlug(property.slug);
      setSlugTouched(true);
      setPropertyCode(property.property_code ?? '');
      setLocationId(property.location_id ?? '');
      setSubtitle(property.subtitle ?? '');
      setDescription(property.description ?? '');
      const normalizedSize: SizeCategory =
        property.size_category === 'small' ||
        property.size_category === 'medium' ||
        property.size_category === 'large'
          ? property.size_category
          : 'medium';
      setSizeCategory(normalizedSize);
      setMinGuests(String(property.min_guests ?? 1));
      setMaxGuests(String(property.max_guests ?? 10));
      setBedrooms(String(property.bedrooms ?? 3));
      setBathrooms(String(property.bathrooms ?? 3));
      setCheckIn(property.check_in ?? '3:00 PM');
      setCheckOut(property.check_out ?? '12:00 PM');
      setAmenities(property.amenities ?? []);
      setImages(property.images ?? []);
      setIsActive(property.is_active);
      setIsFeatured(property.is_featured);
      setSeoTitle(property.seo_title ?? '');
      setSeoDescription(property.seo_description ?? '');
      setShowSeo(Boolean(property.seo_title || property.seo_description));
    } else {
      setName('');
      setSlug('');
      setSlugTouched(false);
      setPropertyCode('');
      setLocationId('');
      setSubtitle('');
      setDescription('');
      setSizeCategory('medium');
      setMinGuests('1');
      setMaxGuests('10');
      setBedrooms('3');
      setBathrooms('3');
      setCheckIn('3:00 PM');
      setCheckOut('12:00 PM');
      setAmenities([]);
      setImages([]);
      // Default to inactive/draft when adding a new property
      setIsActive(false);
      setIsFeatured(false);
      setSeoTitle('');
      setSeoDescription('');
      setShowSeo(false);
    }

    setAmenityInput('');
    setError(null);
  }, [open, property]);

  if (!open) return null;

  function handleNameChange(value: string) {
    setName(value);
    if (!slugTouched) {
      setSlug(slugifyPropertyName(value));
    }
  }

  function handleAddAmenity(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (
      amenities.some((item) => item.toLowerCase() === trimmed.toLowerCase())
    ) {
      setAmenityInput('');
      return;
    }
    setAmenities((prev) => [...prev, trimmed]);
    setAmenityInput('');
  }

  function handleRemoveAmenity(target: string) {
    setAmenities((prev) => prev.filter((item) => item !== target));
  }

  async function handleFileSelect(files: FileList | null) {
    if (!files || files.length === 0) return;

    setUploadingImages(true);
    setError(null);

    try {
      const folderHint = slug || name || 'property';
      const uploadedUrls: string[] = [];

      for (const file of Array.from(files)) {
        const url = await uploadPropertyImage(file, folderHint);
        uploadedUrls.push(url);
      }

      setImages((prev) => [...prev, ...uploadedUrls]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to upload property image.'
      );
    } finally {
      setUploadingImages(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  function handleMoveImage(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  async function handleRemoveImage(index: number) {
    const url = images[index];
    setImages((prev) => prev.filter((_, idx) => idx !== index));
    // Best-effort cleanup from storage bucket (only removes if it's in property-images)
    try {
      await deletePropertyImage(url);
    } catch {
      // Ignore storage cleanup failure; DB array update is authoritative
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const finalSlug = slugifyPropertyName(slug || trimmedName);

    if (!trimmedName) {
      setError('Property name is required.');
      return;
    }

    if (!finalSlug) {
      setError('A valid URL slug is required.');
      return;
    }

    const parsedMinGuests = Math.max(1, Number.parseInt(minGuests, 10) || 1);
    const parsedMaxGuests = Math.max(
      parsedMinGuests,
      Number.parseInt(maxGuests, 10) || parsedMinGuests
    );
    const parsedBedrooms = Math.max(0, Number.parseInt(bedrooms, 10) || 0);
    const parsedBathrooms = Math.max(0, Number.parseInt(bathrooms, 10) || 0);

    const payload: PropertyFormPayload = {
      location_id: locationId || null,
      name: trimmedName,
      slug: finalSlug,
      subtitle: subtitle.trim() || null,
      description: description.trim() || null,
      min_guests: parsedMinGuests,
      max_guests: parsedMaxGuests,
      bedrooms: parsedBedrooms,
      bathrooms: parsedBathrooms,
      check_in: checkIn.trim() || '3:00 PM',
      check_out: checkOut.trim() || '12:00 PM',
      amenities,
      images,
      seo_title: seoTitle.trim() || null,
      seo_description: seoDescription.trim() || null,
      is_active: isActive,
      is_featured: isFeatured,
      size_category: sizeCategory,
      property_code: propertyCode.trim().toUpperCase() || null,
    };

    setSaving(true);
    try {
      const saved = isEditing && property
        ? await updateProperty(property.id, payload)
        : await createProperty(payload);
      onSaved(saved, !isEditing);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save property.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <FullScreenSheet
      zIndex={50}
      animationClass="ops-animate-push-in"
      backgroundColor="var(--color-bone)"
      desktopWidthClass="md:w-[min(740px,92vw)]"
      onBackdropClick={onClose}
      role="dialog"
      ariaModal
      ariaLabel={isEditing ? 'Edit Property' : 'New Property'}
    >
      {({ isKeyboardOpen }) => (
        <>
      {/* Fixed Header */}
      <header
        className="shrink-0 z-10 border-b px-4 py-3"
        style={{
          backgroundColor: 'var(--color-bone)',
          borderColor: 'var(--color-moss)',
          paddingTop: 'max(12px, env(safe-area-inset-top))',
        }}
      >
        <div className="mx-auto flex max-w-[430px] md:max-w-none md:px-2 items-center justify-between gap-3">
          <h2 className="ops-screen-title text-[26px]">
            {isEditing ? 'Edit Property' : 'New Property'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border bg-white"
            style={{
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* Scrollable Form Body */}
      <form
        id="property-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-6 pt-4"
      >
        <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 space-y-4">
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

          {/* Section 1: Basic Info */}
          <section className="ops-card space-y-3.5">
            <h3
              className="text-[13px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Basic Information
            </h3>

            <div className="space-y-1.5">
              <label className="ops-label" htmlFor="prop-name">
                Property Name *
              </label>
              <input
                id="prop-name"
                type="text"
                required
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Al Maha Oasis Villa"
                className="ops-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-slug">
                  URL Slug *
                </label>
                <input
                  id="prop-slug"
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                  placeholder="al-maha-oasis"
                  className="ops-input"
                />
              </div>

              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-code">
                  Property Code
                </label>
                <input
                  id="prop-code"
                  type="text"
                  value={propertyCode}
                  onChange={(e) => setPropertyCode(e.target.value.toUpperCase())}
                  placeholder="e.g. FS01"
                  className="ops-input uppercase"
                />
              </div>
            </div>

            {locations.length > 0 && (
              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-location">
                  Location
                </label>
                <OpsSelect
                  id="prop-location"
                  value={locationId}
                  onChange={setLocationId}
                  placeholder="Select location..."
                  ariaLabel="Location"
                  options={[
                    { value: '', label: 'Select location...' },
                    ...locations.map((loc) => ({
                      value: loc.id,
                      label: loc.name,
                    })),
                  ]}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <span className="ops-label">Size Category</span>
              <div className="grid grid-cols-3 gap-2">
                {SIZE_CATEGORIES.map((option) => {
                  const active = sizeCategory === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setSizeCategory(option.value)}
                      className="h-11 cursor-pointer rounded-full border text-[13px] font-semibold transition-colors"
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
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="ops-label" htmlFor="prop-subtitle">
                Subtitle
              </label>
              <input
                id="prop-subtitle"
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Short tagline shown on the website"
                className="ops-input"
              />
            </div>

            <div className="space-y-1.5">
              <label className="ops-label" htmlFor="prop-description">
                Description
              </label>
              <textarea
                id="prop-description"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Full property overview for guests..."
                className="ops-input min-h-[104px] py-3"
              />
            </div>
          </section>

          {/* Section 2: Capacity & Timings */}
          <section className="ops-card space-y-3.5">
            <h3
              className="text-[13px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Capacity &amp; Timings
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-min-guests">
                  Min Guests
                </label>
                <input
                  id="prop-min-guests"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={minGuests}
                  onChange={(e) => setMinGuests(e.target.value)}
                  className="ops-input ops-tabular"
                />
              </div>

              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-max-guests">
                  Max Guests
                </label>
                <input
                  id="prop-max-guests"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={maxGuests}
                  onChange={(e) => setMaxGuests(e.target.value)}
                  className="ops-input ops-tabular"
                />
              </div>

              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-bedrooms">
                  Bedrooms
                </label>
                <input
                  id="prop-bedrooms"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={bedrooms}
                  onChange={(e) => setBedrooms(e.target.value)}
                  className="ops-input ops-tabular"
                />
              </div>

              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-bathrooms">
                  Bathrooms
                </label>
                <input
                  id="prop-bathrooms"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={bathrooms}
                  onChange={(e) => setBathrooms(e.target.value)}
                  className="ops-input ops-tabular"
                />
              </div>

              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-checkin">
                  Check-in Time
                </label>
                <input
                  id="prop-checkin"
                  type="text"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  placeholder="3:00 PM"
                  className="ops-input"
                />
              </div>

              <div className="space-y-1.5">
                <label className="ops-label" htmlFor="prop-checkout">
                  Check-out Time
                </label>
                <input
                  id="prop-checkout"
                  type="text"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  placeholder="12:00 PM"
                  className="ops-input"
                />
              </div>
            </div>
          </section>

          {/* Section 3: Photos */}
          <section className="ops-card space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                className="text-[13px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--color-graphite)' }}
              >
                Photos ({images.length})
              </h3>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => void handleFileSelect(e.target.files)}
              />

              <button
                type="button"
                disabled={uploadingImages}
                onClick={() => fileInputRef.current?.click()}
                className="ops-btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13px]"
              >
                <ImagePlus size={15} />
                {uploadingImages ? 'Uploading...' : 'Add Photos'}
              </button>
            </div>

            {images.length === 0 ? (
              <p
                className="rounded-[14px] border border-dashed px-4 py-5 text-center text-[13px]"
                style={{
                  borderColor: 'var(--color-moss)',
                  color: 'var(--color-graphite)',
                }}
              >
                No photos uploaded yet. First photo is used as the cover image on
                the public website.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {images.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="overflow-hidden rounded-[14px] border bg-white"
                    style={{ borderColor: 'var(--color-moss)' }}
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#f1efdf]">
                      <img
                        src={url}
                        alt={`Property photo ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      {idx === 0 && (
                        <span
                          className="ops-pill absolute left-2 top-2"
                          style={{
                            backgroundColor: 'var(--color-forest-ink)',
                            color: 'var(--color-vivid-lime)',
                          }}
                        >
                          Cover
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between border-t px-2 py-1.5"
                      style={{ borderColor: 'var(--color-moss)' }}
                    >
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveImage(idx, -1)}
                          aria-label="Move photo left"
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border disabled:opacity-35"
                          style={{
                            borderColor: 'var(--color-moss)',
                            color: 'var(--color-charcoal)',
                          }}
                        >
                          <ArrowLeft size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === images.length - 1}
                          onClick={() => handleMoveImage(idx, 1)}
                          aria-label="Move photo right"
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border disabled:opacity-35"
                          style={{
                            borderColor: 'var(--color-moss)',
                            color: 'var(--color-charcoal)',
                          }}
                        >
                          <ArrowRight size={13} />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleRemoveImage(idx)}
                        aria-label="Remove photo"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
                        style={{
                          backgroundColor: 'var(--color-terracotta)',
                          color: 'var(--color-deep-rust)',
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section 4: Amenities */}
          <section className="ops-card space-y-3">
            <h3
              className="text-[13px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Amenities
            </h3>

            <div className="flex gap-2">
              <input
                type="text"
                value={amenityInput}
                onChange={(e) => setAmenityInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddAmenity(amenityInput);
                  }
                }}
                placeholder="Add custom amenity..."
                className="ops-input flex-1"
              />
              <button
                type="button"
                onClick={() => handleAddAmenity(amenityInput)}
                className="ops-btn-secondary flex h-12 shrink-0 items-center gap-1 px-4"
              >
                <Plus size={16} />
                Add
              </button>
            </div>

            {amenities.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {amenities.map((item) => (
                  <span
                    key={item}
                    className="ops-pill ops-pill--sage flex items-center gap-1.5"
                  >
                    {item}
                    <button
                      type="button"
                      onClick={() => handleRemoveAmenity(item)}
                      aria-label={`Remove ${item}`}
                      className="cursor-pointer border-0 bg-transparent p-0"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="space-y-1.5 pt-1">
              <p
                className="text-[11px] font-medium"
                style={{ color: 'var(--color-graphite)' }}
              >
                Quick add:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_AMENITIES.filter(
                  (preset) =>
                    !amenities.some(
                      (a) => a.toLowerCase() === preset.toLowerCase()
                    )
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleAddAmenity(preset)}
                    className="ops-pill cursor-pointer border"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      borderColor: 'var(--color-moss)',
                      color: 'var(--color-charcoal)',
                    }}
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Section 5: Visibility & Publishing */}
          <section className="ops-card space-y-3">
            <h3
              className="text-[13px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Website Publishing
            </h3>

            <label
              className="flex cursor-pointer items-center justify-between gap-3 rounded-[14px] border px-3.5 py-3"
              style={{
                borderColor: 'var(--color-moss)',
                backgroundColor: isActive
                  ? 'var(--color-sage)'
                  : 'var(--color-peach)',
              }}
            >
              <div>
                <p
                  className="text-[14px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  {isActive ? 'Live on Public Website' : 'Draft (Hidden)'}
                </p>
                <p
                  className="text-[12px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  {isActive
                    ? 'Visible to customers on the public website.'
                    : 'Only visible in this internal operations app.'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-5 w-5 accent-[#07503f]"
              />
            </label>

            <label
              className="flex cursor-pointer items-center justify-between gap-3 rounded-[14px] border px-3.5 py-3"
              style={{ borderColor: 'var(--color-moss)' }}
            >
              <div className="flex items-center gap-2">
                <Star
                  size={16}
                  style={{ color: 'var(--color-forest-ink)' }}
                  fill={isFeatured ? 'var(--color-forest-ink)' : 'none'}
                />
                <div>
                  <p
                    className="text-[14px] font-semibold"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    Featured Property
                  </p>
                  <p
                    className="text-[12px]"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Highlight in featured listings on the public site.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="h-5 w-5 accent-[#07503f]"
              />
            </label>
          </section>

          {/* Section 6: Optional SEO */}
          <section className="ops-card space-y-3">
            <button
              type="button"
              onClick={() => setShowSeo((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent p-0 text-left"
            >
              <span
                className="text-[13px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--color-graphite)' }}
              >
                SEO Metadata (Optional)
              </span>
              {showSeo ? (
                <ChevronUp size={16} style={{ color: 'var(--color-graphite)' }} />
              ) : (
                <ChevronDown
                  size={16}
                  style={{ color: 'var(--color-graphite)' }}
                />
              )}
            </button>

            {showSeo && (
              <div className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <label className="ops-label" htmlFor="prop-seo-title">
                    SEO Title
                  </label>
                  <input
                    id="prop-seo-title"
                    type="text"
                    value={seoTitle}
                    onChange={(e) => setSeoTitle(e.target.value)}
                    placeholder="Custom page title for search engines"
                    className="ops-input"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="ops-label" htmlFor="prop-seo-desc">
                    SEO Description
                  </label>
                  <textarea
                    id="prop-seo-desc"
                    rows={3}
                    value={seoDescription}
                    onChange={(e) => setSeoDescription(e.target.value)}
                    placeholder="Meta description for search results"
                    className="ops-input min-h-[84px] py-3"
                  />
                </div>
              </div>
            )}
          </section>
        </div>
      </form>

      {/* Pinned Footer CTA */}
      <footer
        className="shrink-0 border-t px-4 pt-3"
        style={{
          backgroundColor: 'var(--color-bone)',
          borderColor: 'var(--color-moss)',
          paddingBottom: isKeyboardOpen
            ? '10px'
            : 'max(14px, var(--safe-bottom))',
        }}
      >
        <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 md:flex md:justify-end">
          <button
            type="submit"
            form="property-form"
            disabled={saving || uploadingImages}
            className="ops-btn-primary w-full"
          >
            {saving
              ? 'Saving Property...'
              : isEditing
                ? 'Save Changes'
                : 'Create Property'}
          </button>
        </div>
      </footer>
        </>
      )}
    </FullScreenSheet>
  );
}
