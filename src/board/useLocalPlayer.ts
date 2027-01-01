import { useCallback, useEffect, useRef, useState } from 'react';
import { soundUrl } from '../api';

export interface Playing {
  /** Different for each play, because the same sound can run several times at once. */
  key: number;
  id: string;
  /** Unknown until the browser has read the file. */
  seconds: number | null;
}

/** Plays sounds on this device. Every tap starts one more, so they can be repeated quickly and run over each other. */
export function useLocalPlayer(onProblem: (id: string) => void) {
  const elements = useRef(new Map<number, HTMLAudioElement>());
  const nextKey = useRef(1);
  const [playing, setPlaying] = useState<Playing[]>([]);

  const play = useCallback((id: string) => {
    const key = nextKey.current++;
    const element = new Audio(soundUrl(id));
    const finish = () => {
      elements.current.delete(key);
      setPlaying(all => all.filter(other => other.key !== key));
    };
    element.onended = finish;
    element.onerror = finish;
    // Also when a headset button or a phone call pauses it. Nothing on the page could start it again.
    element.onpause = finish;
    element.onplaying = () => setPlaying(all => all.map(other =>
      other.key === key ? { ...other, seconds: Number.isFinite(element.duration) ? element.duration : null } : other));
    elements.current.set(key, element);
    setPlaying(all => [...all, { key, id, seconds: null }]);
    element.play().catch((error: DOMException) => {
      finish();
      // Stopped before it started.
      if (error.name !== 'AbortError') onProblem(id);
    });
  }, [onProblem]);

  const stop = useCallback(() => elements.current.forEach(element => element.pause()), []);
  useEffect(() => stop, [stop]);
  return { playing, play, stop };
}
