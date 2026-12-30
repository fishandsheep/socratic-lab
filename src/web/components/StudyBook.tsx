import { useId } from 'react';

export function StudyBook() {
  const id = useId();
  return (
    <svg className="study-book" viewBox="0 0 200 110" fill="none" aria-hidden>
      <defs>
        <linearGradient id={id} x2="0.9" y2="1">
          <stop stopColor="color-mix(in srgb, var(--accent) 70%, white)" />
          <stop offset=".54" stopColor="var(--accent)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--accent) 78%, black)" />
        </linearGradient>
        <linearGradient id={id + '-page'}>
          <stop stopColor="#fffbeb" />
          <stop offset=".48" stopColor="white" />
          <stop offset="1" stopColor="#fde68a" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeLinecap="round" strokeLinejoin="round">
        <path d="M48 45Q48 41 53 42L100 54L147 42Q152 41 152 45L152 86Q152 90 148 90Q123 88 106 98Q100 102 94 98Q77 88 52 90Q48 90 48 86Z"
          fill={`url(#${id})`} strokeWidth="2" />
        {[false, true].map(right => (
          <g key={String(right)} transform={right ? 'translate(200 0) scale(-1 1)' : undefined}>
            <path d="M100 94Q80 83 54 84V39Q81 38 100 52Z" fill="#fcd34d" />
            <path d="M100 92Q80 79 57 79V34Q83 34 100 52Z" fill="#fef3c7" />
            <g className="book-page">
              <path d="M100 91Q81 74 61 74V27Q84 28 100 48Z" fill={`url(#${id}-page)`} />
              <path d="M69 42Q82 44 92 54M69 50Q82 52 92 62M69 58Q78 59 84 64" strokeWidth="2.4" opacity=".46" />
            </g>
          </g>
        ))}
        <path d="M124 31L133 28V60L128 57L124 64Z" fill={`url(#${id})`} />
      </g>
      <g className="book-stars" fill={`url(#${id})`}>
        <path d="M101 2Q102 17 117 18Q102 19 101 34Q100 19 85 18Q100 17 101 2Z" />
        <path d="M41 19Q42 28 51 29Q42 30 41 39Q40 30 31 29Q40 28 41 19ZM165 49Q166 56 173 57Q166 58 165 65Q164 58 157 57Q164 56 165 49Z" />
        <circle cx="149" cy="19" r="3" />
        <circle cx="28" cy="68" r="2.5" />
      </g>
    </svg>
  );
}
