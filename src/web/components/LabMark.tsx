import { useId } from 'react';

// Rotating ellipses form a continuous ink rosette at any display density.
export function LabMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 128 128" aria-hidden className={className} fill="none">
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#42b5ff" />
          <stop offset=".5" stopColor="#5556f5" />
          <stop offset="1" stopColor="#ae61f8" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeWidth="1.65">
        {Array.from({ length: 32 }, (_, i) => (
          <ellipse key={i} cx="64" cy="51" rx="23" ry="43" transform={`rotate(${i * 11.25} 64 64)`} />
        ))}
      </g>
    </svg>
  );
}
