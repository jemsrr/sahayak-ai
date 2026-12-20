export default function Logo({ className = 'size-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#4f46e5" />
      <path d="M9 11.5A3.5 3.5 0 0 1 12.5 8h7A3.5 3.5 0 0 1 23 11.5v5a3.5 3.5 0 0 1-3.5 3.5H15l-4.2 3.4c-.5.4-1.3 0-1.3-.6V20.6A3.5 3.5 0 0 1 9 17.5z" fill="#fff" />
      <circle cx="13" cy="14" r="1.4" fill="#4f46e5" />
      <circle cx="19" cy="14" r="1.4" fill="#4f46e5" />
    </svg>
  );
}
