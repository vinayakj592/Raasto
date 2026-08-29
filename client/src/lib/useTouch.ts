import { useEffect, useState } from 'react';

/** Live "is this a touch-first device" signal (tracks DevTools toggles too). */
export function useTouch(): boolean {
  const [touch, setTouch] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(hover: none)');
    const onChange = () => setTouch(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return touch;
}
