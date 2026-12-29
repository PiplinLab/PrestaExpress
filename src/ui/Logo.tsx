/** El nombre como está en el papel: inclinado, pesado y con las rayas de velocidad. */
export const Logo = ({ className = '' }: { className?: string }) => (
  <span role="img" aria-label="PrestaExpress" className={`inline-block leading-[0.95] font-extrabold italic ${className}`}>
    <span className="flex items-center gap-[0.2em]">
      PRESTA
      <svg viewBox="0 0 50 20" className="h-[0.62em] w-[1.6em] text-sol" aria-hidden>
        <path d="M6 3h44M3 10h36M0 17h26" stroke="currentColor" strokeWidth="4" />
      </svg>
    </span>
    <span className="ml-[0.7em] block">EXPRESS</span>
  </span>
)
