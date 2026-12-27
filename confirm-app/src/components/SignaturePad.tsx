import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface SignaturePadProps {
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
}

export function SignaturePad({ onChange, disabled = false }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const strokeLengthRef = useRef(0);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#07503f';
      strokeLengthRef.current = 0;
      setHasStroke(false);
      onChange(null);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function getPoint(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    drawingRef.current = true;
    lastPointRef.current = pt;

    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
    ctx.stroke();
    strokeLengthRef.current += 0.2;
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const prev = lastPointRef.current;
    if (!canvas || !ctx || !prev) return;

    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    strokeLengthRef.current += dist;
    lastPointRef.current = pt;
    if (!hasStroke && strokeLengthRef.current >= 14) {
      setHasStroke(true);
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }

    const canvas = canvasRef.current;
    if (canvas && strokeLengthRef.current >= 14) {
      setHasStroke(true);
      onChange(canvas.toDataURL('image/png'));
    }
  }

  function handleClear() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    strokeLengthRef.current = 0;
    setHasStroke(false);
    onChange(null);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium" style={{ color: 'var(--color-graphite)' }}>
          Signature *
        </span>
        {hasStroke && (
          <button
            type="button"
            onClick={handleClear}
            disabled={disabled}
            className="text-[12px] font-medium underline underline-offset-2 cursor-pointer bg-transparent border-0 p-0 disabled:opacity-45"
            style={{ color: 'var(--color-graphite)' }}
          >
            Clear
          </button>
        )}
      </div>

      <div
        className="relative overflow-hidden rounded-[10px] border"
        style={{
          borderColor: hasStroke ? 'var(--color-forest-ink)' : 'var(--color-border)',
          backgroundColor: 'var(--color-field)',
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="block h-[156px] w-full cursor-crosshair select-none"
          style={{ touchAction: 'none' }}
          aria-label="Renter signature drawing area"
        />

        {!hasStroke && (
          <div className="pointer-events-none absolute inset-x-0 bottom-8 text-center">
            <span className="text-[12.5px]" style={{ color: '#8a8d85' }}>
              Sign above the line
            </span>
          </div>
        )}

        {/* Printed signing baseline with quiet × mark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 bottom-5 flex items-end gap-2"
        >
          <span
            className="text-[14px] leading-none pb-[2px] select-none"
            style={{ color: '#a5aa96' }}
          >
            ×
          </span>
          <span
            className="flex-1 border-b border-dashed"
            style={{ borderColor: '#c9ceb9' }}
          />
        </div>
      </div>
    </div>
  );
}
