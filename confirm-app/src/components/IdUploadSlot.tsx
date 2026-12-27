import { useRef, useState, type ChangeEvent } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { verifyAndCompressIdImage, type IdSlotKind } from '../lib/idVerification';

export interface IdSlotValue {
  dataUrl: string;
  status: 'clear' | 'warning';
  reason?: string;
  acceptedAnyway: boolean;
}

interface IdUploadSlotProps {
  slot: IdSlotKind;
  title: string;
  subtitle: string;
  value: IdSlotValue | null;
  onChange: (value: IdSlotValue | null) => void;
  disabled?: boolean;
}

export function IdUploadSlot({
  slot,
  title,
  subtitle,
  value,
  onChange,
  disabled = false,
}: IdUploadSlotProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [checking, setChecking] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileError(null);
    setChecking(true);
    try {
      const result = await verifyAndCompressIdImage(file, slot);
      onChange({
        dataUrl: result.compressedDataUrl,
        status: result.status,
        reason: result.reason,
        acceptedAnyway: result.status === 'clear',
      });
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setChecking(false);
    }
  }

  function triggerPicker() {
    if (disabled || checking) return;
    inputRef.current?.click();
  }

  const isPassport = slot === 'passport';
  const isWarning = value?.status === 'warning';

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        disabled={disabled || checking}
      />

      <div className="flex items-baseline justify-between gap-2">
        <span
          className="text-[12.5px] font-medium"
          style={{ color: 'var(--color-charcoal)' }}
        >
          {title}
        </span>

        {value?.status === 'clear' && (
          <div className="flex items-center gap-3 shrink-0">
            <span
              className="text-[12px] font-medium"
              style={{ color: 'var(--color-forest-ink)' }}
            >
              Verified clear
            </span>
            <button
              type="button"
              onClick={triggerPicker}
              disabled={disabled}
              className="text-[12px] font-medium underline underline-offset-2 cursor-pointer bg-transparent border-0 p-0"
              style={{ color: 'var(--color-graphite)' }}
            >
              Replace
            </button>
          </div>
        )}
      </div>

      {checking ? (
        <div
          className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed px-4 text-center"
          style={{
            borderColor: 'var(--color-forest-ink)',
            backgroundColor: 'var(--color-field)',
            aspectRatio: isPassport ? '4 / 3' : '1.586 / 1',
            minHeight: '144px',
          }}
        >
          <Loader2
            size={18}
            className="animate-spin"
            style={{ color: 'var(--color-forest-ink)' }}
            aria-hidden="true"
          />
          <p className="text-[12.5px] font-medium" style={{ color: 'var(--color-charcoal)' }}>
            Checking photo quality…
          </p>
          <p className="text-[11.5px]" style={{ color: 'var(--color-graphite)' }}>
            Checked locally before upload
          </p>
        </div>
      ) : value ? (
        <div className="space-y-2">
          <div
            className="overflow-hidden rounded-[10px] border"
            style={{
              borderColor:
                isWarning && !value.acceptedAnyway
                  ? 'var(--color-peach-border)'
                  : 'var(--color-border)',
              backgroundColor: 'var(--color-field)',
              aspectRatio: isPassport ? '4 / 3' : '1.586 / 1',
            }}
          >
            <img
              src={value.dataUrl}
              alt={title}
              className="h-full w-full object-contain"
            />
          </div>

          {isWarning && (
            <div
              className="rounded-[10px] border px-3 py-2.5 space-y-2"
              style={{
                backgroundColor: 'var(--color-peach)',
                borderColor: 'var(--color-peach-border)',
              }}
            >
              <p
                className="text-[12px] leading-snug"
                style={{ color: 'var(--color-charcoal)' }}
              >
                {value.reason}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={triggerPicker}
                  disabled={disabled}
                  className="folio-btn-ghost !min-h-[34px] !bg-white !text-[12px] !font-semibold"
                >
                  Replace photo
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...value,
                      acceptedAnyway: !value.acceptedAnyway,
                    })
                  }
                  disabled={disabled}
                  className="text-[12px] font-medium underline underline-offset-2 cursor-pointer bg-transparent border-0 px-1 py-1"
                  style={{
                    color: value.acceptedAnyway
                      ? 'var(--color-forest-ink)'
                      : 'var(--color-graphite)',
                  }}
                >
                  {value.acceptedAnyway ? 'Using this photo ✓' : 'Use anyway'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={triggerPicker}
          disabled={disabled}
          className="flex w-full flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed px-4 py-6 text-center cursor-pointer transition-colors duration-150 hover:bg-[#f7f5eb]"
          style={{
            borderColor: '#c5cab6',
            backgroundColor: 'var(--color-field)',
            aspectRatio: isPassport ? '4 / 3' : '1.586 / 1',
            minHeight: '144px',
          }}
        >
          <Upload
            size={18}
            strokeWidth={1.65}
            style={{ color: 'var(--color-forest-ink)' }}
            aria-hidden="true"
          />
          <span
            className="text-[13.5px] font-medium"
            style={{ color: 'var(--color-charcoal)' }}
          >
            Upload or take photo
          </span>
          <span
            className="text-[11.5px] leading-snug max-w-[220px]"
            style={{ color: 'var(--color-graphite)' }}
          >
            {subtitle}
          </span>
        </button>
      )}

      {fileError && (
        <p
          role="alert"
          className="rounded-[8px] px-3 py-2 text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--color-terracotta)',
            color: 'var(--color-deep-rust)',
          }}
        >
          {fileError}
        </p>
      )}
    </div>
  );
}
