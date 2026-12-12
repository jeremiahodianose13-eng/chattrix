import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Image as ImageIcon,
  Plus,
  Send,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ensureDmRoom, sendMessageToRoom } from '../lib/chatService';
import { formatRelativeTime, makeSafeId } from '../lib/format';
import { uploadMediaFile } from '../lib/upload';
import {
  clampStr,
  LIMITS,
  type PublicProfile,
  type StatusPost,
} from '../types';
import { Avatar } from './Avatar';

interface StatusHubProps {
  me: PublicProfile;
  statuses: StatusPost[];
  profilesById: Record<string, PublicProfile>;
  initialStatusId?: string | null;
  onClearInitialStatus: () => void;
  onReplySent: (roomId: string) => void;
}

const STATUS_THEMES = [
  { id: 'obsidian', label: 'Obsidian', bg: 'from-[#1B1D24] via-[#121419] to-[#0B0C0E]' },
  { id: 'ember', label: 'Ember', bg: 'from-[#451A0A] via-[#24120C] to-[#0E0B0A]' },
  { id: 'midnight', label: 'Midnight', bg: 'from-[#10203A] via-[#0E1626] to-[#0A0C12]' },
  { id: 'forest', label: 'Emerald', bg: 'from-[#0D2A20] via-[#0C1B16] to-[#0A0E0C]' },
  { id: 'plum', label: 'Dusk', bg: 'from-[#2C162E] via-[#1B121F] to-[#0D0A0F]' },
];

const STARTER_INSPIRATION = [
  {
    image: '/src/assets/images/status_night_city_1797081337948.jpg',
    label: 'Night terrace vibes',
  },
  {
    image: '/src/assets/images/status_studio_vibe_1797081339534.jpg',
    label: 'Late night studio',
  },
];

export function StatusHub({
  me,
  statuses,
  profilesById,
  initialStatusId,
  onClearInitialStatus,
  onReplySent,
}: StatusHubProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const viewedIdsRef = useRef<Set<string>>(new Set());

  // Composer modal state
  const [showComposer, setShowComposer] = useState(false);
  const [mediaMode, setMediaMode] = useState<'image' | 'video' | 'text'>('image');
  const [caption, setCaption] = useState('');
  const [themeId, setThemeId] = useState('ember');
  const [uploadedUrl, setUploadedUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Open specific status if tapped from ChatWorkspace strip
  useEffect(() => {
    if (initialStatusId) {
      const idx = statuses.findIndex((s) => s.id === initialStatusId);
      if (idx !== -1) {
        setViewerIndex(idx);
        setProgress(0);
      }
      onClearInitialStatus();
    }
  }, [initialStatusId, statuses, onClearInitialStatus]);

  const activeStatus =
    viewerIndex !== null && statuses[viewerIndex] ? statuses[viewerIndex] : null;

  // Increment viewCount once per viewed status (if not own status)
  useEffect(() => {
    if (!activeStatus) return;
    if (activeStatus.authorId === me.uid) return;
    if (viewedIdsRef.current.has(activeStatus.id)) return;
    viewedIdsRef.current.add(activeStatus.id);

    void updateDoc(doc(db, 'statuses', activeStatus.id), {
      viewCount: increment(1),
    }).catch(() => {
      // ignore benign race errors
    });
  }, [activeStatus?.id, activeStatus?.authorId, me.uid]);

  // Auto-advance timer for photo/text statuses
  useEffect(() => {
    if (!activeStatus || activeStatus.mediaType === 'video') {
      setProgress(0);
      return;
    }
    setProgress(0);
    const interval = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          if (viewerIndex !== null && viewerIndex < statuses.length - 1) {
            setViewerIndex(viewerIndex + 1);
          } else {
            setViewerIndex(null);
          }
          return 0;
        }
        return prev + 2;
      });
    }, 120);
    return () => window.clearInterval(interval);
  }, [activeStatus?.id, activeStatus?.mediaType, viewerIndex, statuses.length]);

  const myStatuses = useMemo(
    () => statuses.filter((s) => s.authorId === me.uid),
    [statuses, me.uid]
  );

  const friendStatuses = useMemo(
    () => statuses.filter((s) => s.authorId !== me.uid),
    [statuses, me.uid]
  );

  const handleFileUpload = async (file: File) => {
    setComposerError(null);
    setUploading(true);
    try {
      const res = await uploadMediaFile(file);
      if (res.mediaCategory === 'image') {
        setMediaMode('image');
        setUploadedUrl(res.url);
      } else if (res.mediaCategory === 'video') {
        setMediaMode('video');
        setUploadedUrl(res.url);
      } else {
        setComposerError('Please choose a photo or video file for Status.');
      }
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handlePublishStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing || uploading) return;
    setComposerError(null);

    if (mediaMode === 'text' && !caption.trim()) {
      setComposerError('Write something to post as your status.');
      return;
    }
    if ((mediaMode === 'image' || mediaMode === 'video') && !uploadedUrl) {
      setComposerError('Upload a photo or video first, or pick a starter photo.');
      return;
    }

    const statusId = makeSafeId('st');
    const payload: Record<string, unknown> = {
      authorId: me.uid,
      authorName: clampStr(me.displayName, LIMITS.DISPLAY_NAME),
      authorPhoto: clampStr(me.photoURL || '', LIMITS.PHOTO_URL),
      visibility: 'public',
      mediaType: mediaMode,
      caption: clampStr(caption, LIMITS.STATUS_CAPTION),
      themeId,
      viewCount: 0,
      createdAt: serverTimestamp(),
    };
    if (uploadedUrl && mediaMode !== 'text') {
      payload.mediaUrl = clampStr(uploadedUrl, LIMITS.FILE_URL);
    }

    setPublishing(true);
    try {
      await setDoc(doc(db, 'statuses', statusId), payload);
      setShowComposer(false);
      setCaption('');
      setUploadedUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `statuses/${statusId}`);
    } finally {
      setPublishing(false);
    }
  };

  const handleDeleteStatus = async (statusId: string) => {
    try {
      await deleteDoc(doc(db, 'statuses', statusId));
      setViewerIndex(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `statuses/${statusId}`);
    }
  };

  const handleReplyToStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStatus || !replyText.trim() || sendingReply) return;
    if (activeStatus.authorId === me.uid) return;

    const friendProfile: PublicProfile = profilesById[activeStatus.authorId] || {
      uid: activeStatus.authorId,
      displayName: activeStatus.authorName,
      photoURL: activeStatus.authorPhoto,
      bio: '',
      visibility: 'public',
      isOnline: false,
    };

    setSendingReply(true);
    try {
      const dmId = await ensureDmRoom(me, friendProfile);
      await sendMessageToRoom(dmId, me, {
        type: 'text',
        text: `Replied to your status: "${replyText.trim()}"`,
      });
      setReplyText('');
      setViewerIndex(null);
      onReplySent(dmId);
    } finally {
      setSendingReply(false);
    }
  };

  const getThemeBg = (id: string) =>
    STATUS_THEMES.find((t) => t.id === id)?.bg || STATUS_THEMES[0].bg;

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-y-auto bg-[#0B0C0E]">
      {/* Header */}
      <header className="shrink-0 px-6 lg:px-10 py-6 border-b border-white/[0.07] bg-[#101216] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            Status Stories
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Post your pic, short video, or late-night thoughts for friends to view and reply to.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowComposer(true)}
          className="min-h-[44px] px-5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Post Status
        </button>
      </header>

      <div className="max-w-6xl w-full mx-auto px-6 lg:px-10 py-8 space-y-10">
        {/* My Status Section */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-white">Your Status</h2>
            <span className="text-xs text-zinc-500 font-mono tabular-nums">
              {myStatuses.length} active
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {/* Add New Card */}
            <button
              type="button"
              onClick={() => setShowComposer(true)}
              className="aspect-[9/14] rounded-2xl border border-dashed border-white/15 hover:border-[#FF6B35]/70 bg-[#13151A] hover:bg-[#181B22] flex flex-col items-center justify-center p-5 text-center transition-colors cursor-pointer group"
            >
              <div className="w-12 h-12 rounded-full bg-[#FF6B35]/15 text-[#FF6B35] group-hover:bg-[#FF6B35] group-hover:text-white flex items-center justify-center mb-3 transition-colors">
                <Plus className="w-6 h-6" />
              </div>
              <span className="text-sm font-semibold text-white">Add to Status</span>
              <span className="text-xs text-zinc-400 mt-1">Photo, video, or text</span>
            </button>

            {myStatuses.map((st) => {
              const globalIdx = statuses.findIndex((item) => item.id === st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setViewerIndex(globalIdx)}
                  className="relative aspect-[9/14] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#13151A] text-left group cursor-pointer"
                >
                  {st.mediaType === 'image' && st.mediaUrl ? (
                    <img
                      src={st.mediaUrl}
                      alt={st.caption || 'Status photo'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : st.mediaType === 'video' && st.mediaUrl ? (
                    <video
                      src={st.mediaUrl}
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div
                      className={`w-full h-full bg-gradient-to-br ${getThemeBg(
                        st.themeId
                      )} flex items-center justify-center p-5 text-center`}
                    >
                      <p className="font-display text-base font-semibold text-white line-clamp-5">
                        {st.caption}
                      </p>
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/35 flex flex-col justify-between p-3.5">
                    <div className="flex items-center justify-between">
                      <Avatar src={st.authorPhoto} name={st.authorName} size="xs" ring />
                      <span className="text-[11px] font-mono tabular-nums text-white/80 inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" />
                        {st.viewCount}
                      </span>
                    </div>
                    <div>
                      {st.caption && st.mediaType !== 'text' && (
                        <p className="text-xs text-white line-clamp-2 mb-1">{st.caption}</p>
                      )}
                      <span className="text-[11px] text-zinc-300 font-mono tabular-nums">
                        {formatRelativeTime(st.createdAt)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Friends' Recent Updates */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-white">
              Friends&apos; Updates
            </h2>
            <span className="text-xs text-zinc-500 font-mono tabular-nums">
              {friendStatuses.length} stories
            </span>
          </div>

          {friendStatuses.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.07] bg-[#13151A] p-8 text-center">
              <p className="text-sm text-zinc-300">
                No friend status posts yet. Share your first update above so friends see you when they join!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {friendStatuses.map((st) => {
                const globalIdx = statuses.findIndex((item) => item.id === st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setViewerIndex(globalIdx)}
                    className="relative aspect-[9/14] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#13151A] text-left group cursor-pointer"
                  >
                    {st.mediaType === 'image' && st.mediaUrl ? (
                      <img
                        src={st.mediaUrl}
                        alt={st.caption || `${st.authorName}'s status`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : st.mediaType === 'video' && st.mediaUrl ? (
                      <video
                        src={st.mediaUrl}
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${getThemeBg(
                          st.themeId
                        )} flex items-center justify-center p-5 text-center`}
                      >
                        <p className="font-display text-base font-semibold text-white line-clamp-5">
                          {st.caption}
                        </p>
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/35 flex flex-col justify-between p-3.5">
                      <Avatar src={st.authorPhoto} name={st.authorName} size="xs" ring />
                      <div>
                        <p className="text-xs font-semibold text-white truncate">
                          {st.authorName}
                        </p>
                        <span className="text-[11px] text-zinc-300 font-mono tabular-nums">
                          {formatRelativeTime(st.createdAt)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Fullscreen Story Viewer */}
      {activeStatus && viewerIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setViewerIndex(null)}
            aria-label="Close status viewer"
            className="absolute top-5 right-5 z-20 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {viewerIndex > 0 && (
            <button
              type="button"
              onClick={() => setViewerIndex(viewerIndex - 1)}
              aria-label="Previous status"
              className="hidden sm:flex absolute left-6 z-20 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          {viewerIndex < statuses.length - 1 && (
            <button
              type="button"
              onClick={() => setViewerIndex(viewerIndex + 1)}
              aria-label="Next status"
              className="hidden sm:flex absolute right-6 z-20 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}

          <div className="relative w-full max-w-[420px] h-[86vh] max-h-[780px] rounded-3xl overflow-hidden bg-[#13151A] border border-white/10 flex flex-col">
            {/* Segmented Progress Bar */}
            <div className="absolute top-3 left-3 right-3 z-20 flex gap-1.5">
              {statuses.map((st, idx) => (
                <div
                  key={st.id}
                  className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
                >
                  <div
                    className="h-full bg-white transition-all duration-100"
                    style={{
                      width:
                        idx < viewerIndex
                          ? '100%'
                          : idx === viewerIndex
                            ? `${activeStatus.mediaType === 'video' ? 100 : progress}%`
                            : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Author Bar */}
            <div className="absolute top-7 left-4 right-4 z-20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar
                  src={activeStatus.authorPhoto}
                  name={activeStatus.authorName}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {activeStatus.authorName}
                  </p>
                  <p className="text-[11px] text-zinc-300 font-mono tabular-nums">
                    {formatRelativeTime(activeStatus.createdAt)} · {activeStatus.viewCount} views
                  </p>
                </div>
              </div>

              {activeStatus.authorId === me.uid && (
                <button
                  type="button"
                  onClick={() => void handleDeleteStatus(activeStatus.id)}
                  title="Delete status"
                  className="p-2 rounded-full bg-black/40 hover:bg-red-500/80 text-white transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Story Body */}
            <div className="flex-1 relative flex items-center justify-center bg-black">
              {activeStatus.mediaType === 'image' && activeStatus.mediaUrl ? (
                <img
                  src={activeStatus.mediaUrl}
                  alt={activeStatus.caption || 'Status image'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : activeStatus.mediaType === 'video' && activeStatus.mediaUrl ? (
                <video
                  src={activeStatus.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  onEnded={() => {
                    if (viewerIndex < statuses.length - 1) setViewerIndex(viewerIndex + 1);
                    else setViewerIndex(null);
                  }}
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${getThemeBg(
                    activeStatus.themeId
                  )} flex items-center justify-center p-8 text-center`}
                >
                  <p className="font-display text-2xl font-bold text-white leading-snug">
                    {activeStatus.caption}
                  </p>
                </div>
              )}

              {/* Caption & Reply Scrim */}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-5 pt-16">
                {activeStatus.mediaType !== 'text' && activeStatus.caption && (
                  <p className="text-sm text-white mb-4 leading-relaxed">
                    {activeStatus.caption}
                  </p>
                )}

                {activeStatus.authorId !== me.uid && (
                  <form onSubmit={handleReplyToStatus} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={`Reply to ${activeStatus.authorName.split(' ')[0]}...`}
                      className="flex-1 bg-white/10 backdrop-blur-md border border-white/20 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-300 outline-none focus:border-[#FF6B35]"
                    />
                    <button
                      type="submit"
                      disabled={sendingReply || !replyText.trim()}
                      className="min-h-[42px] min-w-[42px] rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post Status Modal */}
      {showComposer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#13151A] border border-white/10 rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Post to Your Status
              </h2>
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode selector */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#1A1D24] rounded-xl mb-5">
              <button
                type="button"
                onClick={() => setMediaMode('image')}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  mediaMode === 'image' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Photo
              </button>
              <button
                type="button"
                onClick={() => setMediaMode('video')}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  mediaMode === 'video' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Video
              </button>
              <button
                type="button"
                onClick={() => setMediaMode('text')}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  mediaMode === 'text' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                Text Vibe
              </button>
            </div>

            <form onSubmit={handlePublishStatus} className="space-y-4">
              {mediaMode !== 'text' ? (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={mediaMode === 'image' ? 'image/*' : 'video/*'}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="w-full py-6 px-4 rounded-2xl border border-dashed border-white/15 hover:border-[#FF6B35]/60 bg-[#1A1D24] flex flex-col items-center gap-2 text-sm text-zinc-300 cursor-pointer"
                  >
                    <Upload className="w-5 h-5 text-[#FF6B35]" />
                    <span>
                      {uploading
                        ? 'Uploading...'
                        : uploadedUrl
                          ? 'Uploaded · Click to replace'
                          : mediaMode === 'image'
                            ? 'Upload a photo from your device'
                            : 'Upload a short video clip (up to 25 MB)'}
                    </span>
                  </button>

                  {uploadedUrl && mediaMode === 'image' && (
                    <img
                      src={uploadedUrl}
                      alt="Preview"
                      className="w-full max-h-52 object-cover rounded-xl border border-white/10"
                    />
                  )}

                  {uploadedUrl && mediaMode === 'video' && (
                    <video
                      src={uploadedUrl}
                      controls
                      className="w-full max-h-52 rounded-xl bg-black border border-white/10"
                    />
                  )}

                  {mediaMode === 'image' && (
                    <div>
                      <p className="text-xs text-zinc-500 mb-2">Or pick a quick backdrop:</p>
                      <div className="grid grid-cols-2 gap-2.5">
                        {STARTER_INSPIRATION.map((item) => (
                          <button
                            key={item.image}
                            type="button"
                            onClick={() => setUploadedUrl(item.image)}
                            className={`relative h-20 rounded-xl overflow-hidden border transition-all cursor-pointer ${
                              uploadedUrl === item.image
                                ? 'border-[#FF6B35] ring-2 ring-[#FF6B35]/40'
                                : 'border-white/10 opacity-80 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={item.image}
                              alt={item.label}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-1.5 left-2 text-[11px] font-medium text-white drop-shadow">
                              {item.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div
                    className={`h-44 rounded-2xl bg-gradient-to-br ${getThemeBg(
                      themeId
                    )} border border-white/10 flex items-center justify-center p-6 text-center`}
                  >
                    <p className="font-display text-xl font-bold text-white line-clamp-4">
                      {caption || 'What is on your mind tonight?'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {STATUS_THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setThemeId(t.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          themeId === t.id
                            ? 'border-[#FF6B35] bg-[#FF6B35]/15 text-white'
                            : 'border-white/10 bg-[#1A1D24] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  {mediaMode === 'text' ? 'Your Status Text' : 'Caption (optional)'}
                </label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.STATUS_CAPTION}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Share what you're up to..."
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35] resize-none"
                />
              </div>

              {composerError && <p className="text-xs text-red-400">{composerError}</p>}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowComposer(false)}
                  className="px-4 py-2 text-sm text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing || uploading}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {publishing ? 'Posting...' : 'Post Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
