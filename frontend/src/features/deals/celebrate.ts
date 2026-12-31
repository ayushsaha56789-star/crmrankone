const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#8b5cf6'];

/**
 * A short confetti burst for a won deal. Plain DOM + Web Animations, so it
 * needs no React tree and cleans up after itself. Skipped for people who
 * prefer reduced motion.
 */
export function celebrate(origin?: { x: number; y: number }): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    overflow: 'hidden',
    zIndex: '70',
  });
  document.body.appendChild(layer);
  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? window.innerHeight * 0.35;
  const pieces = 70;
  let finished = 0;
  for (let i = 0; i < pieces; i++) {
    const piece = document.createElement('span');
    const size = 6 + Math.random() * 6;
    Object.assign(piece.style, {
      position: 'absolute',
      left: `${x}px`,
      top: `${y}px`,
      width: `${size}px`,
      height: `${size * (Math.random() > 0.5 ? 0.45 : 1)}px`,
      background: COLORS[i % COLORS.length]!,
      borderRadius: Math.random() > 0.6 ? '999px' : '2px',
    });
    layer.appendChild(piece);
    const angle = Math.random() * Math.PI * 2;
    const speed = 160 + Math.random() * 260;
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed - 220;
    const spin = (Math.random() - 0.5) * 900;
    const animation = piece.animate?.(
      [
        { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 1 },
        {
          transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${spin / 2}deg)`,
          opacity: 1,
          offset: 0.45,
        },
        {
          transform: `translate(calc(-50% + ${dx * 1.3}px), calc(-50% + ${dy + 520}px)) rotate(${spin}deg)`,
          opacity: 0,
        },
      ],
      { duration: 1300 + Math.random() * 700, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)', fill: 'forwards' },
    );
    const done = () => {
      finished += 1;
      if (finished === pieces) layer.remove();
    };
    if (animation) animation.onfinish = done;
    else done();
  }
  // Belt and braces: never leave the layer behind.
  window.setTimeout(() => layer.remove(), 2600);
}
