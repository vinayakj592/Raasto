import { useEffect } from 'react';

let openModals = 0;

/** Prevents the page behind a modal from scrolling while it is open,
 *  padding for the vanished scrollbar so the layout doesn't jump, and
 *  tagging <body> so CSS can blur the page under any modal. */
export function useLockBodyScroll() {
  useEffect(() => {
    const { overflow, paddingRight } = document.body.style;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    openModals += 1;
    document.body.classList.add('modal-open');
    return () => {
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      openModals -= 1;
      if (openModals === 0) document.body.classList.remove('modal-open');
    };
  }, []);
}
