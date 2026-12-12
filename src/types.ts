import type { Timestamp } from 'firebase/firestore';

export type NavTab = 'chats' | 'reels' | 'status' | 'people';

export interface PublicProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  bio: string;
  visibility: 'public' | 'hidden';
  isOnline: boolean;
  lastSeen?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Room {
  id: string;
  roomId: string;
  type: 'dm' | 'group' | 'public';
  name: string;
  description: string;
  avatarUrl: string;
  createdBy: string;
  memberIds: string[];
  lastMessageText: string;
  lastMessageSender: string;
  lastMessageAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type MessageType = 'text' | 'image' | 'video' | 'file' | 'reel' | 'call';

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  type: MessageType;
  text: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileMimeType?: string;
  reelVideoId?: string;
  reelTitle?: string;
  createdAt?: Timestamp | null;
}

export type CallType = 'voice' | 'video';
export type CallStatus = 'ringing' | 'active' | 'ended' | 'declined';

export interface CallSession {
  id: string;
  callId: string;
  roomId: string;
  callerId: string;
  callerName: string;
  callerPhoto: string;
  calleeId: string;
  calleeName: string;
  calleePhoto: string;
  callType: CallType;
  status: CallStatus;
  offerType?: string;
  offerSdp?: string;
  answerType?: string;
  answerSdp?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StatusPost {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  visibility: 'public';
  mediaType: 'text' | 'image' | 'video';
  caption: string;
  mediaUrl?: string;
  themeId: string;
  viewCount: number;
  createdAt?: Timestamp | null;
}

export type ReelCategory = 'gehgeh' | 'comedy' | 'music' | 'lifestyle' | 'community';

export interface ReelItem {
  id: string;
  reelKey: string;
  source: 'youtube' | 'upload';
  youtubeId?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  title: string;
  creatorName: string;
  authorId?: string;
  authorPhoto?: string;
  viewsLabel?: string;
  category: ReelCategory;
  isCommunity?: boolean;
  createdAt?: Timestamp | null;
}

export interface ReelComment {
  id: string;
  reelKey: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  visibility: 'public';
  createdAt?: Timestamp | null;
}

export interface UploadedFileResult {
  url: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  mediaCategory: 'image' | 'video' | 'file';
}

// Validation limits synchronized with firebase-blueprint.json
export const LIMITS = {
  DISPLAY_NAME: 80,
  BIO: 160,
  PHOTO_URL: 500,
  ROOM_NAME: 80,
  ROOM_DESC: 200,
  LAST_MSG_TEXT: 300,
  MESSAGE_TEXT: 2000,
  FILE_URL: 500,
  FILE_NAME: 180,
  FILE_SIZE_MAX: 25 * 1024 * 1024,
  STATUS_CAPTION: 400,
  REEL_TITLE: 160,
  REEL_COMMENT: 300,
} as const;

export function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}
