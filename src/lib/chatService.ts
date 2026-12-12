import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { clampStr, LIMITS, type MessageType, type PublicProfile } from '../types';
import { makeDmRoomId, makeSafeId } from './format';

export const LOUNGE_ROOM_ID = 'chattrix_lounge';
export const LOUNGE_COVER_URL = '/src/assets/images/chattrix_lounge_cover_1797081337380.jpg';

export async function syncUserOnSignIn(user: User): Promise<void> {
  const uid = user.uid;
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Chattrix Friend', LIMITS.DISPLAY_NAME) || 'Chattrix Friend';
  const photoURL = clampStr(user.photoURL || '', LIMITS.PHOTO_URL);
  const email = clampStr(user.email || `${uid}@chattrix.app`, 200);

  // 1. Public profile (no PII)
  const pubRef = doc(db, 'publicProfiles', uid);
  try {
    const snap = await getDoc(pubRef);
    if (!snap.exists()) {
      await setDoc(pubRef, {
        uid,
        displayName,
        photoURL,
        bio: "Hey there! Let's be friends on Chattrix.",
        visibility: 'public',
        isOnline: true,
        lastSeen: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, {
        isOnline: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicProfiles/${uid}`);
  }

  // 2. Private PII record (strictly owner-only)
  const privRef = doc(db, 'userPrivate', uid);
  try {
    const snap = await getDoc(privRef);
    if (!snap.exists()) {
      await setDoc(privRef, {
        uid,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.email !== email) {
      await updateDoc(privRef, {
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `userPrivate/${uid}`);
  }
}

export async function setUserOffline(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'publicProfiles', uid), {
      isOnline: false,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore errors during sign-out or tab close
  }
}

export async function updateMyProfile(
  uid: string,
  updates: { displayName: string; bio: string; visibility: 'public' | 'hidden'; photoURL?: string }
): Promise<void> {
  const path = `publicProfiles/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      displayName: clampStr(updates.displayName, LIMITS.DISPLAY_NAME) || 'Chattrix Friend',
      bio: clampStr(updates.bio, LIMITS.BIO),
      visibility: updates.visibility,
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.photoURL === 'string') {
      payload.photoURL = clampStr(updates.photoURL, LIMITS.PHOTO_URL);
    }
    await updateDoc(doc(db, 'publicProfiles', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureLoungeRoom(user: User): Promise<void> {
  const roomRef = doc(db, 'rooms', LOUNGE_ROOM_ID);
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      await setDoc(roomRef, {
        roomId: LOUNGE_ROOM_ID,
        type: 'public',
        name: 'Chattrix Lounge',
        description: "Open community hangout — say hello, share clips, and make friends.",
        avatarUrl: LOUNGE_COVER_URL,
        createdBy: user.uid,
        memberIds: [user.uid],
        lastMessageText: "Welcome to Chattrix — let's be friends!",
        lastMessageSender: 'Chattrix',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${LOUNGE_ROOM_ID}`);
  }
}

export async function ensureDmRoom(me: PublicProfile, friend: PublicProfile): Promise<string> {
  const roomId = makeDmRoomId(me.uid, friend.uid);
  const roomRef = doc(db, 'rooms', roomId);
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      await setDoc(roomRef, {
        roomId,
        type: 'dm',
        name: clampStr(`${me.displayName} & ${friend.displayName}`, LIMITS.ROOM_NAME),
        description: 'Direct conversation',
        avatarUrl: '',
        createdBy: me.uid,
        memberIds: [me.uid, friend.uid],
        lastMessageText: 'Started a new conversation',
        lastMessageSender: clampStr(me.displayName, LIMITS.DISPLAY_NAME),
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
  }
}

export async function createGroupRoom(
  me: PublicProfile,
  name: string,
  description: string,
  friendIds: string[]
): Promise<string> {
  const roomId = makeSafeId('grp');
  const uniqueMembers = Array.from(new Set([me.uid, ...friendIds])).slice(0, 20);
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await setDoc(roomRef, {
      roomId,
      type: 'group',
      name: clampStr(name, LIMITS.ROOM_NAME) || 'New Group',
      description: clampStr(description, LIMITS.ROOM_DESC),
      avatarUrl: '',
      createdBy: me.uid,
      memberIds: uniqueMembers,
      lastMessageText: `${me.displayName} created this group`,
      lastMessageSender: clampStr(me.displayName, LIMITS.DISPLAY_NAME),
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }
}

export interface SendMessagePayload {
  type: MessageType;
  text: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileMimeType?: string;
  reelVideoId?: string;
  reelTitle?: string;
}

export async function sendMessageToRoom(
  roomId: string,
  me: PublicProfile,
  payload: SendMessagePayload
): Promise<void> {
  const messageId = makeSafeId('msg');
  const msgPath = `rooms/${roomId}/messages/${messageId}`;
  const msgDoc: Record<string, unknown> = {
    senderId: me.uid,
    senderName: clampStr(me.displayName, LIMITS.DISPLAY_NAME) || 'Friend',
    senderPhoto: clampStr(me.photoURL || '', LIMITS.PHOTO_URL),
    type: payload.type,
    text: clampStr(payload.text, LIMITS.MESSAGE_TEXT),
    createdAt: serverTimestamp(),
  };

  if (payload.fileUrl) msgDoc.fileUrl = clampStr(payload.fileUrl, LIMITS.FILE_URL);
  if (payload.fileName) msgDoc.fileName = clampStr(payload.fileName, LIMITS.FILE_NAME);
  if (typeof payload.fileSize === 'number') msgDoc.fileSize = Math.min(payload.fileSize, LIMITS.FILE_SIZE_MAX);
  if (payload.fileMimeType) msgDoc.fileMimeType = clampStr(payload.fileMimeType, 120);
  if (payload.reelVideoId) msgDoc.reelVideoId = clampStr(payload.reelVideoId, 64);
  if (payload.reelTitle) msgDoc.reelTitle = clampStr(payload.reelTitle, 180);

  try {
    await setDoc(doc(db, 'rooms', roomId, 'messages', messageId), msgDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }

  const previewText =
    payload.type === 'image'
      ? payload.text || 'Shared a photo'
      : payload.type === 'video'
        ? payload.text || 'Shared a video'
        : payload.type === 'file'
          ? `Shared ${payload.fileName || 'a file'}`
          : payload.type === 'reel'
            ? `Shared reel: ${payload.reelTitle || 'Trending video'}`
            : payload.type === 'call'
              ? payload.text || 'Started a call'
              : payload.text;

  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      lastMessageText: clampStr(previewText, LIMITS.LAST_MSG_TEXT) || 'New message',
      lastMessageSender: clampStr(me.displayName, LIMITS.DISPLAY_NAME) || 'Friend',
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function deleteMessageFromRoom(roomId: string, messageId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/messages/${messageId}`);
  }
}
