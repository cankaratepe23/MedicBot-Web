import type { Effect, Me, Share, Track, TrackDetails } from './types';

export const apiUrl: string = import.meta.env.VITE_BOT_API_URL;
const loginUrl = apiUrl + import.meta.env.VITE_BOT_LOGIN_PATH;

/** The message can be shown to the user as it is. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function goToLogin() {
  window.location.href = loginUrl;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(apiUrl + path, { credentials: 'include', ...init });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError("Can't reach MedicBot. Check your connection and try again.", 0);
  }

  if (response.status === 401) {
    throw new ApiError('You are logged out. Log in again to continue.', 401);
  }
  if (!response.ok) {
    throw new ApiError(await errorText(response), response.status);
  }
  return response;
}

async function errorText(response: Response): Promise<string> {
  const text = (await response.text().catch(() => '')).trim();
  // A page or a JSON answer comes from the web server or the framework, and says nothing to a person.
  return text && !/^[<{]/.test(text) && text.length < 500 ? text : `MedicBot answered with an error (${response.status}).`;
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> => (await request(path, init)).json() as Promise<T>;

function detailsForm(details: TrackDetails): FormData {
  const form = new FormData();
  form.set('name', details.name);
  details.aliases.forEach(alias => form.append('aliases', alias));
  details.tags.forEach(tag => form.append('tags', tag));
  if (details.isGlobal !== undefined) form.set('isGlobal', String(details.isGlobal));
  return form;
}

export const getMe = () => json<Me>('User/@me');
export const getBalance = () => json<number>('User/@me/Balance');
export const getTracks = () => json<Track[]>('Audio?enriched=true');
export const getFrequent = () => json<Track[]>('Audio/Frequent');
export const getShares = () => json<Share[]>('User/@me/Shares');

export async function getRecents(): Promise<Track[]> {
  const recents = await json<{ audioTrackDto: Track | null; order: number }[]>('Audio/Recents');
  return recents.sort((a, b) => b.order - a.order).flatMap(recent => recent.audioTrackDto ?? []);
}

/** Returns the price, or null when nothing was charged. */
export async function playInDiscord(guildId: string, trackId: string, effect?: Effect): Promise<number | null> {
  const query = new URLSearchParams({ audioNameOrId: trackId, searchById: 'true', ...(effect && { effect }) });
  const price = await json<number>(`Audio/Play/${guildId}?${query}`);
  return price >= 0 ? price : null;
}

export const setFavorite = (trackId: string, isFavorite: boolean) =>
  request(`User/@me/Favorites/${trackId}`, { method: isFavorite ? 'POST' : 'DELETE' });

export const share = (trackId: string) => json<{ code: string; url: string }>(`Audio/${trackId}/Share`, { method: 'POST' });
export const removeShare = (code: string) => request(`Share/${code}`, { method: 'DELETE' });

export const addTrack = (file: Blob, fileName: string, details: TrackDetails, signal?: AbortSignal) => {
  const body = detailsForm(details);
  body.set('file', file, fileName);
  return json<Track>('Audio', { method: 'POST', body, signal });
};
export const saveDetails = (trackId: string, details: TrackDetails) =>
  json<Track>(`Audio/${trackId}/Details`, { method: 'POST', body: detailsForm(details) });
export const deleteTrack = (trackId: string) => request(`Audio/${trackId}`, { method: 'DELETE' });

/** The sound itself. Browsers send the login cookie along, so this also works in an <audio> element or a link. */
export const soundUrl = (trackId: string) => `${apiUrl}Audio/${trackId}`;
export const getSound = (trackId: string) => request(`Audio/${trackId}?download=true`);

const extensions: Record<string, string> = {
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/flac': 'flac', 'video/mp4': 'mp4', 'video/webm': 'webm',
};

/** A sound as a file to save or send, with the name that the server suggests. */
export async function getSoundFile({ id, name }: { id: string; name: string }): Promise<File> {
  const response = await getSound(id);
  const blob = await response.blob();
  const type = blob.type.split(';')[0].trim();
  const header = response.headers.get('content-disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  const fallback = name + (extensions[type] ? `.${extensions[type]}` : '');
  return new File([blob], encoded ? decodeURIComponent(encoded) : /filename="?([^";]+)"?/i.exec(header)?.[1] ?? fallback, { type });
}
