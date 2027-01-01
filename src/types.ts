export interface Track {
  id: string;
  name: string;
  aliases: string[];
  tags: string[];
  isFavorite: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  /** People in every server may use it. Otherwise only members of the home server. */
  isGlobal?: boolean;
}

export interface Guild {
  id: string;
  name: string;
  iconUrl: string | null;
  isInVoice: boolean;
}

export interface Me {
  id: string;
  name: string;
  avatarUrl: string | null;
  canAdd: boolean;
  /** Runs the bot, and decides which sounds are for every server. */
  isOwner?: boolean;
  guilds: Guild[];
}

export interface Share {
  code: string;
  url: string;
  trackId: string;
  trackName: string;
  createdAt: string;
}

export interface TrackDetails {
  name: string;
  aliases: string[];
  tags: string[];
  isGlobal?: boolean;
}

export type Effect = 'nightcore' | 'slow' | 'fast' | 'deep' | 'bass' | 'loud';
