import { useEffect, useRef } from 'react';

/** Tells a slow answer whether the part of the page that asked is still there. */
export function useIsHere() {
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; };
  }, []);
  return isHere;
}
