import { useEffect } from 'react';

const motionOk = () => 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Fades [data-reveal] elements inside rootRef in as they scroll into view.
// Pass `deps` that change when new revealable content appears (e.g. data that
// loaded later). Does nothing when the visitor prefers reduced motion; the CSS
// then keeps everything visible.
export function useReveal(rootRef, deps = []) {
  useEffect(() => {
    if (!motionOk()) return undefined;
    document.documentElement.classList.add('reveal-on');
    return () => document.documentElement.classList.remove('reveal-on');
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motionOk()) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.1 }
    );
    root.querySelectorAll('[data-reveal]:not(.is-visible)').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
