import { useCallback, useEffect, useRef, useState } from 'react';
import { soundUrl } from '../api';

export interface Playing {
  id: string;
  /** Unknown until the browser has read the file. */
  seconds: number | null;
}

/** Plays sounds on this device, one at a time. The same sound again stops it. */
export function useLocalPlayer(onProblem: (text: string) => void) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<Playing | null>(null);
  const current = useRef<string | null>(null);

  const stop = useCallback(() => {
    audio.current?.pause();
    current.current = null;
    setPlaying(null);
  }, []);

  const play = useCallback((id: string) => {
    if (current.current === id) {
      stop();
      return;
    }

    // One element for all sounds: iPhones only allow sound from an element that was started by a tap before.
    const element = audio.current ??= new Audio();
    element.onended = stop;
    element.onplaying = () => {
      if (current.current === id) setPlaying({ id, seconds: Number.isFinite(element.duration) ? element.duration : null });
    };
    element.src = soundUrl(id);
    current.current = id;
    setPlaying({ id, seconds: null });
    element.play().catch((error: DOMException) => {
      // Another sound was started before this one could.
      if (current.current !== id || error.name === 'AbortError') return;
      stop();
      onProblem("This sound can't be played on this device.");
    });
  }, [stop, onProblem]);

  useEffect(() => stop, [stop]);
  return { playing, play, stop };
}
