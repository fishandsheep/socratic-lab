export function LabMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" aria-hidden className={className} fill="var(--accent)">
      <path d="M18 1C19.2 7.3 20.7 8.8 27 10C20.7 11.2 19.2 12.7 18 19C16.8 12.7 15.3 11.2 9 10C15.3 8.8 16.8 7.3 18 1Z" />
      <path d="M2 13Q11 14 16.5 21V30Q10 24 2 23ZM34 13Q25 14 19.5 21V30Q26 24 34 23Z" />
      <path d="M3 27Q11 28 18 33Q25 28 33 27" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
