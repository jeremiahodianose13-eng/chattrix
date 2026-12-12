import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CircleDot,
  Film,
  LogOut,
  MessageSquare,
  Users,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  ensureDmRoom,
  ensureLoungeRoom,
  LOUNGE_ROOM_ID,
  sendMessageToRoom,
  setUserOffline,
  syncUserOnSignIn,
} from './lib/chatService';
import { makeSafeId } from './lib/format';
import {
  clampStr,
  LIMITS,
  type CallSession,
  type CallType,
  type NavTab,
  type PublicProfile,
  type Room,
  type StatusPost,
} from './types';
import { Avatar } from './components/Avatar';
import { CallOverlay } from './components/CallOverlay';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IntroAuthScreen } from './components/IntroAuthScreen';
import { PeopleDirectory } from './components/PeopleDirectory';
import { ReelsFeed } from './components/ReelsFeed';
import { StatusHub } from './components/StatusHub';

function ChattrixApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('chats');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(LOUNGE_ROOM_ID);
  const [initialStatusId, setInitialStatusId] = useState<string | null>(null);

  // Live synced data
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [myProfileDoc, setMyProfileDoc] = useState<PublicProfile | null>(null);
  const [publicRooms, setPublicRooms] = useState<Room[]>([]);
  const [myRooms, setMyRooms] = useState<Room[]>([]);
  const [statuses, setStatuses] = useState<StatusPost[]>([]);

  // Calling state
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);

  // 1. Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await syncUserOnSignIn(nextUser);
          await ensureLoungeRoom(nextUser);
        } catch (err) {
          console.error('Initialization sync error:', err);
        }
      }
    });
    return unsub;
  }, []);

  // Mark offline on tab close
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    const onUnload = () => {
      void setUserOffline(uid);
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [user?.uid]);

  const uid = user?.uid;

  // 2. Subscribe to my own profile doc
  useEffect(() => {
    if (!authReady || !uid) {
      setMyProfileDoc(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'publicProfiles', uid),
      (snap) => {
        if (snap.exists()) {
          setMyProfileDoc(snap.data() as PublicProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `publicProfiles/${uid}`)
    );
    return unsub;
  }, [authReady, uid]);

  // 3. Subscribe to public profiles directory
  useEffect(() => {
    if (!authReady || !uid) {
      setProfiles([]);
      return;
    }
    const q = query(
      collection(db, 'publicProfiles'),
      where('visibility', '==', 'public'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PublicProfile);
        setProfiles(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
    );
    return unsub;
  }, [authReady, uid]);

  // 4. Subscribe to public rooms (Chattrix Lounge) + user's DMs/Groups
  useEffect(() => {
    if (!authReady || !uid) {
      setPublicRooms([]);
      setMyRooms([]);
      return;
    }
    const pubQ = query(
      collection(db, 'rooms'),
      where('type', '==', 'public'),
      limit(10)
    );
    const unsubPub = onSnapshot(
      pubQ,
      (snap) => {
        setPublicRooms(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Room, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rooms')
    );

    const mineQ = query(
      collection(db, 'rooms'),
      where('memberIds', 'array-contains', uid),
      limit(40)
    );
    const unsubMine = onSnapshot(
      mineQ,
      (snap) => {
        setMyRooms(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Room, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rooms')
    );

    return () => {
      unsubPub();
      unsubMine();
    };
  }, [authReady, uid]);

  // 5. Subscribe to active Status stories
  useEffect(() => {
    if (!authReady || !uid) {
      setStatuses([]);
      return;
    }
    const q = query(
      collection(db, 'statuses'),
      where('visibility', '==', 'public'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StatusPost, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setStatuses(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'statuses')
    );
    return unsub;
  }, [authReady, uid]);

  // 6. Listen for incoming ringing calls targeted to current user
  useEffect(() => {
    if (!authReady || !uid) {
      setIncomingCall(null);
      return;
    }
    const q = query(
      collection(db, 'calls'),
      where('calleeId', '==', uid),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const ringing = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) }))
          .filter((c) => c.status === 'ringing')
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setIncomingCall(ringing[0] || null);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'calls')
    );
    return unsub;
  }, [authReady, uid]);

  const me: PublicProfile | null = useMemo(() => {
    if (!user) return null;
    if (myProfileDoc) return myProfileDoc;
    return {
      uid: user.uid,
      displayName: user.displayName || user.email?.split('@')[0] || 'Chattrix Friend',
      photoURL: user.photoURL || '',
      bio: "Hey there! Let's be friends on Chattrix.",
      visibility: 'public',
      isOnline: true,
    };
  }, [user, myProfileDoc]);

  const profilesById = useMemo(() => {
    const map: Record<string, PublicProfile> = {};
    for (const p of profiles) map[p.uid] = p;
    if (me) map[me.uid] = me;
    return map;
  }, [profiles, me]);

  const allRooms = useMemo(() => {
    const map = new Map<string, Room>();
    for (const r of [...publicRooms, ...myRooms]) {
      map.set(r.id, r);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ta = a.lastMessageAt?.toMillis?.() || 0;
      const tb = b.lastMessageAt?.toMillis?.() || 0;
      return tb - ta;
    });
  }, [publicRooms, myRooms]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message.replace('Firebase: ', '')
          : 'Google sign-in could not be completed.';
      setAuthError(msg);
    }
  };

  const handleSignOut = async () => {
    if (user?.uid) {
      await setUserOffline(user.uid);
    }
    await signOut(auth);
  };

  const handleMessageFriend = useCallback(
    async (friend: PublicProfile) => {
      if (!me) return;
      const dmRoomId = await ensureDmRoom(me, friend);
      setActiveRoomId(dmRoomId);
      setActiveTab('chats');
    },
    [me]
  );

  const handleStartCall = useCallback(
    async (room: Room, friend: PublicProfile, callType: CallType) => {
      if (!me || activeCall) return;
      const callId = makeSafeId('call');
      const newCall: Omit<CallSession, 'id' | 'createdAt' | 'updatedAt'> & {
        createdAt: ReturnType<typeof serverTimestamp>;
        updatedAt: ReturnType<typeof serverTimestamp>;
      } = {
        callId,
        roomId: room.id,
        callerId: me.uid,
        callerName: clampStr(me.displayName, LIMITS.DISPLAY_NAME),
        callerPhoto: clampStr(me.photoURL || '', LIMITS.PHOTO_URL),
        calleeId: friend.uid,
        calleeName: clampStr(friend.displayName, LIMITS.DISPLAY_NAME),
        calleePhoto: clampStr(friend.photoURL || '', LIMITS.PHOTO_URL),
        callType,
        status: 'ringing',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'calls', callId), newCall);
        await sendMessageToRoom(room.id, me, {
          type: 'call',
          text: callType === 'video' ? 'Started a video call' : 'Started a voice call',
        });
        setActiveCall({
          id: callId,
          callId,
          roomId: room.id,
          callerId: me.uid,
          callerName: me.displayName,
          callerPhoto: me.photoURL,
          calleeId: friend.uid,
          calleeName: friend.displayName,
          calleePhoto: friend.photoURL,
          callType,
          status: 'ringing',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `calls/${callId}`);
      }
    },
    [me, activeCall]
  );

  const handleCallFriendDirect = useCallback(
    async (friend: PublicProfile, callType: CallType) => {
      if (!me) return;
      const dmRoomId = await ensureDmRoom(me, friend);
      const room: Room = allRooms.find((r) => r.id === dmRoomId) || {
        id: dmRoomId,
        roomId: dmRoomId,
        type: 'dm',
        name: friend.displayName,
        description: 'Direct conversation',
        avatarUrl: friend.photoURL,
        createdBy: me.uid,
        memberIds: [me.uid, friend.uid],
        lastMessageText: '',
        lastMessageSender: '',
      };
      await handleStartCall(room, friend, callType);
    },
    [me, allRooms, handleStartCall]
  );

  const handleDeclineIncoming = useCallback(async (call: CallSession) => {
    try {
      await updateDoc(doc(db, 'calls', call.callId), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // already ended
    }
    setIncomingCall(null);
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0C0E] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 border-2 border-[#FF6B35] border-t-transparent rounded-full animate-spin" />
          <p className="font-display text-sm text-zinc-400">Opening Chattrix...</p>
        </div>
      </div>
    );
  }

  if (!user || !me) {
    return (
      <IntroAuthScreen onGoogleSignIn={handleGoogleSignIn} authError={authError} />
    );
  }

  const navItems: Array<{ id: NavTab; label: string; icon: typeof MessageSquare }> = [
    { id: 'chats', label: 'Chats', icon: MessageSquare },
    { id: 'reels', label: 'Reels', icon: Film },
    { id: 'status', label: 'Status', icon: CircleDot },
    { id: 'people', label: 'People', icon: Users },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B0C0E] text-[#F4F4F5] flex flex-col md:flex-row">
      {/* Desktop Left Navigation Rail */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex w-[76px] shrink-0 flex-col items-center justify-between py-5 border-r border-white/[0.07] bg-[#0E1014]"
      >
        <div className="flex flex-col items-center gap-6">
          {/* Brand Monogram */}
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            title="Chattrix"
            className="w-11 h-11 rounded-2xl bg-[#FF6B35] text-white font-display font-bold text-xl flex items-center justify-center shadow-lg shadow-[#FF6B35]/20 cursor-pointer"
          >
            C
          </button>

          <div className="flex flex-col items-center gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-14 py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#FF6B35]/15 text-[#FF6B35]'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Profile & Sign Out */}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('people')}
            title={me.displayName}
            className="cursor-pointer"
          >
            <Avatar src={me.photoURL} name={me.displayName} size="sm" isOnline />
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            title="Sign out"
            aria-label="Sign out"
            className="w-10 h-10 rounded-xl text-zinc-500 hover:text-red-400 hover:bg-white/[0.05] flex items-center justify-center transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </nav>

      {/* Main Active Workspace */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden pb-16 md:pb-0">
        {activeTab === 'chats' && (
          <ChatWorkspace
            me={me}
            rooms={allRooms}
            profilesById={profilesById}
            statuses={statuses}
            activeRoomId={activeRoomId}
            onSelectRoom={(id) => setActiveRoomId(id)}
            onStartCall={(room, friend, type) => void handleStartCall(room, friend, type)}
            onOpenStatusTab={(stId) => {
              if (stId) setInitialStatusId(stId);
              setActiveTab('status');
            }}
            onOpenPeopleTab={() => setActiveTab('people')}
          />
        )}

        {activeTab === 'reels' && (
          <ReelsFeed
            me={me}
            rooms={allRooms}
            profilesById={profilesById}
            onSharedToRoom={(roomId) => {
              setActiveRoomId(roomId);
              setActiveTab('chats');
            }}
          />
        )}

        {activeTab === 'status' && (
          <StatusHub
            me={me}
            statuses={statuses}
            profilesById={profilesById}
            initialStatusId={initialStatusId}
            onClearInitialStatus={() => setInitialStatusId(null)}
            onReplySent={(dmId) => {
              setActiveRoomId(dmId);
              setActiveTab('chats');
            }}
          />
        )}

        {activeTab === 'people' && (
          <PeopleDirectory
            me={me}
            profiles={profiles}
            onMessageFriend={handleMessageFriend}
            onCallFriend={handleCallFriendDirect}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Tab Bar (<= 15% mobile height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#101216]/95 backdrop-blur-md border-t border-white/[0.08] grid grid-cols-5 items-center px-1"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                isActive ? 'text-[#FF6B35]' : 'text-zinc-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-zinc-500 cursor-pointer"
        >
          <LogOut className="w-5 h-5" />
          <span className="text-[10px] font-medium">Sign out</span>
        </button>
      </nav>

      {/* Global WebRTC Voice/Video Call Overlay */}
      <CallOverlay
        me={me}
        activeCall={activeCall}
        incomingCall={incomingCall}
        onAcceptIncoming={(call) => {
          setIncomingCall(null);
          setActiveCall(call);
        }}
        onDeclineIncoming={handleDeclineIncoming}
        onCallClosed={() => setActiveCall(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ChattrixApp />
    </ErrorBoundary>
  );
}
