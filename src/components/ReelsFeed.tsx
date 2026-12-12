import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ChevronDown,
  ChevronUp,
  Film,
  Heart,
  Link2,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { sendMessageToRoom } from '../lib/chatService';
import {
  extractYoutubeId,
  formatRelativeTime,
  makeSafeId,
} from '../lib/format';
import { uploadMediaFile } from '../lib/upload';
import {
  clampStr,
  LIMITS,
  type PublicProfile,
  type ReelCategory,
  type ReelComment,
  type ReelItem,
  type Room,
} from '../types';
import { Avatar } from './Avatar';

interface ReelsFeedProps {
  me: PublicProfile;
  rooms: Room[];
  profilesById: Record<string, PublicProfile>;
  onSharedToRoom: (roomId: string) => void;
}

type FeedFilter = 'for-you' | 'gehgeh' | 'comedy' | 'music' | 'community';

const FILTER_TABS: Array<{ id: FeedFilter; label: string }> = [
  { id: 'for-you', label: 'For You' },
  { id: 'gehgeh', label: 'Geh Geh' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'music', label: 'Music & Dance' },
  { id: 'community', label: 'Community' },
];

export function ReelsFeed({
  me,
  rooms,
  profilesById,
  onSharedToRoom,
}: ReelsFeedProps) {
  const [filter, setFilter] = useState<FeedFilter>('gehgeh');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [trendingReels, setTrendingReels] = useState<ReelItem[]>([]);
  const [communityReels, setCommunityReels] = useState<ReelItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);

  // Likes & Comments (live Firestore)
  const [likesByReel, setLikesByReel] = useState<Record<string, Set<string>>>({});
  const [commentsDrawerReel, setCommentsDrawerReel] = useState<ReelItem | null>(null);
  const [reelComments, setReelComments] = useState<ReelComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Share to Chat modal
  const [shareReel, setShareReel] = useState<ReelItem | null>(null);
  const [sharingRoomId, setSharingRoomId] = useState<string | null>(null);

  // Post a Reel modal
  const [showPostModal, setShowPostModal] = useState(false);
  const [postMode, setPostMode] = useState<'youtube' | 'upload'>('youtube');
  const [postTitle, setPostTitle] = useState('');
  const [postCategory, setPostCategory] = useState<ReelCategory>('gehgeh');
  const [postYoutubeUrl, setPostYoutubeUrl] = useState('');
  const [postUploadedUrl, setPostUploadedUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [submittingPost, setSubmittingPost] = useState(false);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Fetch trending & Geh Geh reels from server API
  const fetchTrending = useCallback(async (selectedFilter: FeedFilter, qText: string) => {
    if (selectedFilter === 'community' && !qText) {
      setTrendingReels([]);
      setLoadingFeed(false);
      return;
    }
    setLoadingFeed(true);
    try {
      const params = new URLSearchParams();
      params.set('category', selectedFilter === 'community' ? 'for-you' : selectedFilter);
      if (qText.trim()) params.set('q', qText.trim());
      const res = await fetch(`/api/reels/trending?${params.toString()}`);
      const data = await res.json();
      if (Array.isArray(data.items)) {
        setTrendingReels(data.items as ReelItem[]);
      } else {
        setTrendingReels([]);
      }
    } catch {
      setTrendingReels([]);
    } finally {
      setLoadingFeed(false);
      setActiveIndex(0);
      if (feedContainerRef.current) {
        feedContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
      }
    }
  }, []);

  useEffect(() => {
    void fetchTrending(filter, activeQuery);
  }, [filter, activeQuery, fetchTrending]);

  // Subscribe to Community Reels in Firestore
  useEffect(() => {
    const q = query(
      collection(db, 'reels'),
      where('visibility', '==', 'public'),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: ReelItem[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              reelKey: d.id,
              source: data.source === 'upload' ? 'upload' : 'youtube',
              youtubeId: data.youtubeId || undefined,
              videoUrl: data.videoUrl || undefined,
              title: data.title || 'Community Reel',
              creatorName: data.authorName || 'Chattrix Creator',
              authorId: data.authorId,
              authorPhoto: data.authorPhoto || '',
              category: (data.category as ReelCategory) || 'community',
              isCommunity: true,
              createdAt: data.createdAt,
            } as ReelItem;
          })
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setCommunityReels(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'reels');
      }
    );
    return unsub;
  }, []);

  // Subscribe to Reel Likes in Firestore
  useEffect(() => {
    const q = query(
      collection(db, 'reelLikes'),
      where('visibility', '==', 'public'),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const map: Record<string, Set<string>> = {};
        for (const d of snap.docs) {
          const data = d.data();
          const key = data.reelKey as string;
          const uid = data.userId as string;
          if (!map[key]) map[key] = new Set();
          map[key].add(uid);
        }
        setLikesByReel(map);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'reelLikes');
      }
    );
    return unsub;
  }, []);

  // Subscribe to Comments for open comments drawer
  useEffect(() => {
    if (!commentsDrawerReel) {
      setReelComments([]);
      return;
    }
    const targetKey = commentsDrawerReel.reelKey;
    const q = query(
      collection(db, 'reelComments'),
      where('visibility', '==', 'public'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ReelComment[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ReelComment, 'id'>),
          }))
          .filter((c) => c.reelKey === targetKey)
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setReelComments(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'reelComments');
      }
    );
    return unsub;
  }, [commentsDrawerReel?.reelKey]);

  const combinedReels = useMemo(() => {
    if (filter === 'community') return communityReels;
    const filteredCommunity = communityReels.filter(
      (r) => filter === 'for-you' || r.category === filter
    );
    // Interleave community reels at the top if matching, followed by live trending YouTube reels
    const seen = new Set<string>();
    const merged: ReelItem[] = [];
    for (const item of [...trendingReels, ...filteredCommunity]) {
      const dedupeKey = item.youtubeId || item.id;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        merged.push(item);
      }
    }
    return merged;
  }, [filter, trendingReels, communityReels]);

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const bounded = Math.max(0, Math.min(combinedReels.length - 1, nextIndex));
      setActiveIndex(bounded);
      const container = feedContainerRef.current;
      if (container) {
        container.scrollTo({
          top: bounded * container.clientHeight,
          behavior: 'smooth',
        });
      }
    },
    [combinedReels.length]
  );

  // Keyboard arrow navigation for desktop TikTok-style browsing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        showPostModal ||
        commentsDrawerReel ||
        shareReel
      ) {
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, scrollToIndex, showPostModal, commentsDrawerReel, shareReel]);

  const handleToggleLike = async (reel: ReelItem) => {
    const likeId = `${reel.reelKey}_${me.uid}`.replace(/[^a-zA-Z0-9_-]/g, '');
    const alreadyLiked = likesByReel[reel.reelKey]?.has(me.uid) || false;
    const likeRef = doc(db, 'reelLikes', likeId);
    try {
      if (alreadyLiked) {
        await deleteDoc(likeRef);
      } else {
        await setDoc(likeRef, {
          reelKey: reel.reelKey,
          userId: me.uid,
          visibility: 'public',
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `reelLikes/${likeId}`);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsDrawerReel || !commentText.trim() || postingComment) return;
    setPostingComment(true);
    const commentId = makeSafeId('rcmt');
    try {
      await setDoc(doc(db, 'reelComments', commentId), {
        reelKey: commentsDrawerReel.reelKey,
        authorId: me.uid,
        authorName: clampStr(me.displayName, LIMITS.DISPLAY_NAME),
        authorPhoto: clampStr(me.photoURL || '', LIMITS.PHOTO_URL),
        text: clampStr(commentText, LIMITS.REEL_COMMENT),
        visibility: 'public',
        createdAt: serverTimestamp(),
      });
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reelComments/${commentId}`);
    } finally {
      setPostingComment(false);
    }
  };

  const handleShareReelToRoom = async (room: Room) => {
    if (!shareReel || sharingRoomId) return;
    setSharingRoomId(room.id);
    try {
      if (shareReel.source === 'youtube' && shareReel.youtubeId) {
        await sendMessageToRoom(room.id, me, {
          type: 'reel',
          text: `Watch this reel: ${shareReel.title}`,
          reelVideoId: shareReel.youtubeId,
          reelTitle: shareReel.title,
        });
      } else if (shareReel.videoUrl) {
        await sendMessageToRoom(room.id, me, {
          type: 'video',
          text: shareReel.title,
          fileUrl: shareReel.videoUrl,
          fileName: `${shareReel.title}.mp4`,
        });
      }
      setShareReel(null);
      onSharedToRoom(room.id);
    } finally {
      setSharingRoomId(null);
    }
  };

  const handleVideoFileChange = async (file: File) => {
    setPostError(null);
    if (!file.type.startsWith('video/')) {
      setPostError('Please choose an MP4 or WebM video file.');
      return;
    }
    setUploadingVideo(true);
    try {
      const res = await uploadMediaFile(file);
      setPostUploadedUrl(res.url);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handlePublishReel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingPost) return;
    setPostError(null);

    const title = clampStr(postTitle, LIMITS.REEL_TITLE);
    if (!title) {
      setPostError('Give your reel a short title.');
      return;
    }

    const reelId = makeSafeId('reel');
    const payload: Record<string, unknown> = {
      authorId: me.uid,
      authorName: clampStr(me.displayName, LIMITS.DISPLAY_NAME),
      authorPhoto: clampStr(me.photoURL || '', LIMITS.PHOTO_URL),
      visibility: 'public',
      source: postMode,
      title,
      category: postCategory,
      createdAt: serverTimestamp(),
    };

    if (postMode === 'youtube') {
      const ytId = extractYoutubeId(postYoutubeUrl);
      if (!ytId) {
        setPostError('Paste a valid YouTube or YouTube Shorts link.');
        return;
      }
      payload.youtubeId = ytId;
    } else {
      if (!postUploadedUrl) {
        setPostError('Upload a video clip first.');
        return;
      }
      payload.videoUrl = postUploadedUrl;
    }

    setSubmittingPost(true);
    try {
      await setDoc(doc(db, 'reels', reelId), payload);
      setShowPostModal(false);
      setPostTitle('');
      setPostYoutubeUrl('');
      setPostUploadedUrl('');
      setFilter('community');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reels/${reelId}`);
    } finally {
      setSubmittingPost(false);
    }
  };

  const getRoomLabel = (room: Room) => {
    if (room.type === 'dm') {
      const otherUid = room.memberIds.find((id) => id !== me.uid);
      return (otherUid && profilesById[otherUid]?.displayName) || room.name;
    }
    return room.name;
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-[#0B0C0E] overflow-hidden">
      {/* Top Reels Filter & Search Bar */}
      <header className="shrink-0 px-4 sm:px-6 py-3.5 border-b border-white/[0.07] bg-[#101216] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1 bg-[#171A20] rounded-xl border border-white/[0.06]">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setActiveQuery('');
                setSearchInput('');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id && !activeQuery
                  ? 'bg-[#FF6B35] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 flex-1 sm:flex-initial justify-end min-w-[240px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setActiveQuery(searchInput.trim());
            }}
            className="relative flex-1 sm:w-64"
          >
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Geh Geh, skits, dance..."
              className="w-full bg-[#171A20] border border-white/[0.08] focus:border-[#FF6B35]/60 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </form>

          <button
            type="button"
            onClick={() => void fetchTrending(filter, activeQuery)}
            title="Refresh trending feed"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-[#171A20] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loadingFeed ? 'animate-spin text-[#FF6B35]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setShowPostModal(true)}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Post Reel
          </button>
        </div>
      </header>

      {/* Main Vertical TikTok-Style Stage */}
      <div className="flex-1 relative min-h-0 flex items-center justify-center overflow-hidden">
        {loadingFeed ? (
          <div className="flex flex-col items-center justify-center text-center p-8">
            <div className="w-10 h-10 border-2 border-[#FF6B35] border-t-transparent rounded-full animate-spin mb-4" />
            <p className="font-display text-base font-semibold text-white">
              Loading trending reels...
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              Fetching {activeQuery || (filter === 'gehgeh' ? 'Geh Geh clips' : 'viral shorts')}
            </p>
          </div>
        ) : combinedReels.length === 0 ? (
          <div className="max-w-md text-center p-8">
            <Film className="w-10 h-10 text-zinc-500 mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-white">
              No reels in this feed yet
            </h2>
            <p className="text-sm text-zinc-400 mt-1 mb-5">
              Try searching another creator or post your own video clip or YouTube Short to kick off the feed.
            </p>
            <button
              type="button"
              onClick={() => setShowPostModal(true)}
              className="px-5 py-2.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-sm font-semibold cursor-pointer"
            >
              Post a Reel
            </button>
          </div>
        ) : (
          <>
            {/* Snap-Scroll Vertical Reel Deck */}
            <div
              ref={feedContainerRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.clientHeight > 0) {
                  const idx = Math.round(el.scrollTop / el.clientHeight);
                  if (idx !== activeIndex && idx >= 0 && idx < combinedReels.length) {
                    setActiveIndex(idx);
                  }
                }
              }}
              className="w-full h-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
            >
              {combinedReels.map((reel, idx) => {
                const isActive = idx === activeIndex;
                const likeSet = likesByReel[reel.reelKey];
                const likeCount = likeSet ? likeSet.size : 0;
                const isLiked = likeSet ? likeSet.has(me.uid) : false;

                return (
                  <article
                    key={reel.id}
                    className="w-full h-full snap-start flex items-center justify-center px-3 py-4 sm:py-6"
                  >
                    <div className="relative h-full max-h-[820px] w-full max-w-[430px] flex items-end gap-3.5">
                      {/* 9:16 Video Frame */}
                      <div className="relative flex-1 h-full rounded-2xl overflow-hidden bg-[#13151A] border border-white/[0.09] shadow-2xl">
                        {reel.source === 'youtube' && reel.youtubeId ? (
                          isActive ? (
                            <iframe
                              src={`https://www.youtube.com/embed/${reel.youtubeId}?autoplay=1&mute=0&loop=1&playlist=${reel.youtubeId}&rel=0&modestbranding=1&playsinline=1`}
                              title={reel.title}
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                              className="w-full h-full"
                            />
                          ) : (
                            <div className="relative w-full h-full bg-black">
                              <img
                                src={
                                  reel.thumbnailUrl ||
                                  `https://i.ytimg.com/vi/${reel.youtubeId}/hqdefault.jpg`
                                }
                                alt={reel.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover opacity-70"
                              />
                            </div>
                          )
                        ) : reel.videoUrl ? (
                          <video
                            src={reel.videoUrl}
                            controls
                            autoPlay={isActive}
                            loop
                            playsInline
                            className="w-full h-full object-cover bg-black"
                          />
                        ) : null}

                        {/* Bottom Metadata Scrim */}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-4 pt-16 pb-5">
                          <div className="flex items-center gap-2.5 mb-2">
                            <Avatar
                              src={reel.authorPhoto}
                              name={reel.creatorName}
                              size="xs"
                            />
                            <span className="text-sm font-semibold text-white truncate">
                              {reel.creatorName}
                            </span>
                          </div>
                          <p className="text-sm text-zinc-100 leading-snug line-clamp-2 mb-1.5">
                            {reel.title}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-zinc-300">
                            <span className="capitalize">{reel.category === 'gehgeh' ? 'Geh Geh' : reel.category}</span>
                            {reel.viewsLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">{reel.viewsLabel}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {idx + 1} / {combinedReels.length}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Vertical TikTok Action Rail */}
                      <div className="flex flex-col items-center gap-4 pb-4 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleLike(reel)}
                          aria-label={isLiked ? 'Unlike reel' : 'Like reel'}
                          className="flex flex-col items-center gap-1 group cursor-pointer"
                        >
                          <span
                            className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all ${
                              isLiked
                                ? 'bg-[#FF6B35] border-[#FF6B35] text-white'
                                : 'bg-[#171A20] border-white/10 text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                          </span>
                          <span className="text-xs font-mono tabular-nums text-zinc-300">
                            {likeCount}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCommentsDrawerReel(reel)}
                          aria-label="Open comments"
                          className="flex flex-col items-center gap-1 cursor-pointer"
                        >
                          <span className="w-12 h-12 rounded-full bg-[#171A20] border border-white/10 text-zinc-200 hover:bg-white/10 flex items-center justify-center transition-colors">
                            <MessageCircle className="w-5 h-5" />
                          </span>
                          <span className="text-xs text-zinc-300">Chat</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setShareReel(reel)}
                          aria-label="Share reel to a Chattrix chat"
                          className="flex flex-col items-center gap-1 cursor-pointer"
                        >
                          <span className="w-12 h-12 rounded-full bg-[#171A20] border border-white/10 text-zinc-200 hover:bg-white/10 flex items-center justify-center transition-colors">
                            <Share2 className="w-5 h-5" />
                          </span>
                          <span className="text-xs text-zinc-300">Send</span>
                        </button>

                        {reel.isCommunity && reel.authorId === me.uid && (
                          <button
                            type="button"
                            onClick={() => void deleteDoc(doc(db, 'reels', reel.id))}
                            aria-label="Delete my reel"
                            className="flex flex-col items-center gap-1 cursor-pointer"
                          >
                            <span className="w-11 h-11 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 flex items-center justify-center transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Up/Down Prev-Next Rail */}
            <div className="hidden md:flex flex-col gap-2.5 absolute right-6 top-1/2 -translate-y-1/2 z-10">
              <button
                type="button"
                disabled={activeIndex <= 0}
                onClick={() => scrollToIndex(activeIndex - 1)}
                aria-label="Previous reel"
                className="w-11 h-11 rounded-full bg-[#171A20] hover:bg-[#232732] border border-white/10 text-white disabled:opacity-30 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                disabled={activeIndex >= combinedReels.length - 1}
                onClick={() => scrollToIndex(activeIndex + 1)}
                aria-label="Next reel"
                className="w-11 h-11 rounded-full bg-[#171A20] hover:bg-[#232732] border border-white/10 text-white disabled:opacity-30 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Comments Slide-Over Drawer */}
      {commentsDrawerReel && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md bg-[#13151A] border-l border-white/10 h-full flex flex-col">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-white">
                  Comments ({reelComments.length})
                </h2>
                <p className="text-xs text-zinc-400 truncate">
                  {commentsDrawerReel.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCommentsDrawerReel(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {reelComments.length === 0 ? (
                <p className="text-sm text-zinc-500 text-center py-10">
                  Be the first to drop a reaction on this reel.
                </p>
              ) : (
                reelComments.map((c) => (
                  <div key={c.id} className="flex items-start gap-3">
                    <Avatar src={c.authorPhoto} name={c.authorName} size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-200 truncate">
                          {c.authorName}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {formatRelativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm text-zinc-300 mt-0.5 break-words">{c.text}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handlePostComment}
              className="p-4 border-t border-white/[0.08] flex items-center gap-2.5"
            >
              <input
                type="text"
                maxLength={LIMITS.REEL_COMMENT}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 bg-[#1A1D24] border border-white/10 focus:border-[#FF6B35] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none"
              />
              <button
                type="submit"
                disabled={postingComment || !commentText.trim()}
                className="min-h-[42px] min-w-[42px] rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Share Reel to Chat Modal */}
      {shareReel && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#13151A] border border-white/10 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-white">
                Send Reel to Chat
              </h2>
              <button
                type="button"
                onClick={() => setShareReel(null)}
                className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 mb-4 line-clamp-2">{shareReel.title}</p>

            <div className="max-h-64 overflow-y-auto space-y-2">
              {rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  disabled={sharingRoomId !== null}
                  onClick={() => void handleShareReelToRoom(room)}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#1A1D24] hover:bg-[#232833] border border-white/[0.06] text-left transition-colors cursor-pointer"
                >
                  <span className="text-sm font-medium text-white truncate">
                    {getRoomLabel(room)}
                  </span>
                  <span className="text-xs font-semibold text-[#FF6B35] shrink-0">
                    {sharingRoomId === room.id ? 'Sending...' : 'Send'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Post Reel Modal */}
      {showPostModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#13151A] border border-white/10 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Post a Reel to Chattrix
              </h2>
              <button
                type="button"
                onClick={() => setShowPostModal(false)}
                className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Source toggle */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#1A1D24] rounded-xl mb-5">
              <button
                type="button"
                onClick={() => setPostMode('youtube')}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  postMode === 'youtube' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                YouTube Short
              </button>
              <button
                type="button"
                onClick={() => setPostMode('upload')}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  postMode === 'upload' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Video
              </button>
            </div>

            <form onSubmit={handlePublishReel} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Title
                </label>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.REEL_TITLE}
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="Geh Geh dropped another classic..."
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Category
                </label>
                <select
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value as ReelCategory)}
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35]"
                >
                  <option value="gehgeh">Geh Geh</option>
                  <option value="comedy">Comedy</option>
                  <option value="music">Music &amp; Dance</option>
                  <option value="lifestyle">Lifestyle</option>
                  <option value="community">Community</option>
                </select>
              </div>

              {postMode === 'youtube' ? (
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    YouTube or Shorts URL
                  </label>
                  <input
                    type="text"
                    required
                    value={postYoutubeUrl}
                    onChange={(e) => setPostYoutubeUrl(e.target.value)}
                    placeholder="https://youtube.com/shorts/..."
                    className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35]"
                  />
                </div>
              ) : (
                <div>
                  <input
                    ref={videoFileInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleVideoFileChange(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => videoFileInputRef.current?.click()}
                    disabled={uploadingVideo}
                    className="w-full py-5 px-4 rounded-xl border border-dashed border-white/15 hover:border-[#FF6B35]/60 bg-[#1A1D24] text-sm text-zinc-300 flex flex-col items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-5 h-5 text-[#FF6B35]" />
                    <span>
                      {uploadingVideo
                        ? 'Uploading clip...'
                        : postUploadedUrl
                          ? 'Video uploaded · Click to replace'
                          : 'Choose MP4 or WebM clip (up to 25 MB)'}
                    </span>
                  </button>
                </div>
              )}

              {postError && (
                <p className="text-xs text-red-400">{postError}</p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPostModal(false)}
                  className="px-4 py-2 text-sm text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPost || uploadingVideo}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {submittingPost ? 'Publishing...' : 'Publish Reel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
