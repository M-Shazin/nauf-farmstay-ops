import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { fetchActiveTermsTemplate, saveBookingTermsTemplate } from '../lib/confirmations';
import { useToast } from '../lib/toast';
import { FullScreenSheet } from './ViewportSheet';

interface EditTermsSheetProps {
  onClose: () => void;
}

export function EditTermsSheet({ onClose }: EditTermsSheetProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState<number>(1);
  const [title, setTitle] = useState('Terms and Undertakings');
  const [clauses, setClauses] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const tpl = await fetchActiveTermsTemplate();
        if (cancelled) return;
        setVersion(tpl.version);
        setTitle(tpl.title);
        setClauses(tpl.clauses.map((c) => c.text));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load terms.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function updateClause(index: number, value: string) {
    setClauses((prev) => prev.map((c, idx) => (idx === index ? value : c)));
  }

  function removeClause(index: number) {
    setClauses((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSave() {
    setError(null);
    const nonEmpty = clauses.map((c) => c.trim()).filter(Boolean);
    if (nonEmpty.length === 0) {
      setError('Keep at least one clause.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveBookingTermsTemplate(
        title.trim() || 'Terms and Undertakings',
        nonEmpty.map((text) => ({ text }))
      );
      setVersion(saved.version);
      setClauses(saved.clauses.map((c) => c.text));
      toast.success(`Published Terms v${saved.version}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish terms.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <FullScreenSheet
      zIndex={65}
      ariaLabel="Edit Booking Agreement Terms"
      desktopWidthClass="md:w-[min(560px,92vw)]"
      onBackdropClick={onClose}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3.5"
        style={{
          backgroundColor: 'var(--color-white)',
          borderColor: 'var(--color-moss)',
          paddingTop: 'max(14px, var(--safe-top))',
        }}
      >
        <div>
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
            Booking Agreement Terms
          </h2>
          <p className="ops-tabular text-[12px]" style={{ color: 'var(--color-graphite)' }}>
            Current active version: v{version} · CEO Only
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="ops-pressable flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer"
          style={{
            backgroundColor: 'var(--color-bone)',
            borderColor: 'var(--color-moss)',
            color: 'var(--color-charcoal)',
          }}
        >
          <X size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div
        className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4"
        style={{ paddingBottom: 'max(24px, var(--safe-bottom))' }}
      >
        {loading ? (
          <div className="ops-card flex items-center justify-center gap-2 py-12">
            <Loader2 size={20} className="animate-spin" style={{ color: 'var(--color-forest-ink)' }} />
            <span className="text-[13px]" style={{ color: 'var(--color-graphite)' }}>
              Loading terms...
            </span>
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                className="rounded-[14px] px-3.5 py-2.5 text-[12.5px] font-medium"
                style={{
                  backgroundColor: 'var(--color-terracotta)',
                  color: 'var(--color-deep-rust)',
                }}
              >
                {error}
              </div>
            )}

            <div className="ops-card space-y-3">
              <div>
                <label
                  htmlFor="terms-title"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Section Heading
                </label>
                <input
                  id="terms-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="ops-input"
                />
              </div>

              <div className="space-y-3 pt-1">
                {clauses.map((clause, idx) => (
                  <div key={idx} className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span
                        className="ops-tabular text-[12px] font-semibold"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        Clause {idx + 1}
                      </span>
                      {clauses.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeClause(idx)}
                          aria-label={`Remove clause ${idx + 1}`}
                          className="text-[12px] font-medium flex items-center gap-1 cursor-pointer bg-transparent border-0"
                          style={{ color: 'var(--color-deep-rust)' }}
                        >
                          <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                          Remove
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={clause}
                      onChange={(e) => updateClause(idx, e.target.value)}
                      className="ops-input"
                      style={{ minHeight: '84px' }}
                    />
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setClauses((prev) => [...prev, ''])}
                className="ops-btn-secondary w-full !min-h-[42px] !text-[13px]"
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
                Add Clause
              </button>
            </div>

            <p className="text-[12px] leading-snug" style={{ color: 'var(--color-graphite)' }}>
              Publishing saves a new version (v{version + 1}). Previously signed booking agreements keep their exact original wording permanently.
            </p>
          </>
        )}
      </div>

      <div
        className="shrink-0 border-t px-4 py-3"
        style={{
          backgroundColor: 'var(--color-white)',
          borderColor: 'var(--color-moss)',
          paddingBottom: 'max(14px, var(--safe-bottom))',
        }}
      >
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void handleSave()}
          className="ops-btn-primary w-full"
        >
          {saving ? 'Publishing...' : `Publish Version ${version + 1}`}
        </button>
      </div>
    </FullScreenSheet>
  );
}
