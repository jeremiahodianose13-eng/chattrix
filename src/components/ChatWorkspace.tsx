import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Paperclip,
  Phone,
  Play,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  createGroupRoom,
  deleteMessageFromRoom,
  sendMessageToRoom,
} from '../lib/chatService';
import {
  formatFileSize,
  formatMessageTime,
  formatRelativeTime,
} from '../lib/format';
import { uploadMediaFile } from '../lib/upload';
import type {
  CallType,
  Message,
  PublicProfile,
  Room,
  StatusPost,
  UploadedFileResult,
} from '../types';
import { Avatar } from './Avatar';

interface ChatWorkspaceProps {
  me: PublicProfile;
  rooms: Room[];
  profilesById: Record<string, PublicProfile>;
  statuses: StatusPost[];
  activeRoomId: string | null;
  onSelectRoom: (roomId: string) => void;
  onStartCall: (room: Room, friend: PublicProfile, callType: CallType) => void;
  onOpenStatusTab: (statusId?: string) => void;
  onOpenPeopleTab: () => void;
}

export function ChatWorkspace({
  me,
  rooms,
  profilesById,
  statuses,
  activeRoomId,
  onSelectRoom,
  onStartCall,
  onOpenStatusTab,
  onOpenPeopleTab,
}: ChatWorkspaceProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [pendingUpload, setPendingUpload] = useState<UploadedFileResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [playingReelMsgId, setPlayingReelMsgId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  // Create group modal state
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) || rooms[0] || null,
    [rooms, activeRoomId]
  );

  const getRoomDisplayInfo = (room: Room) => {
    if (room.type === 'dm') {
      const otherUid = room.memberIds.find((id) => id !== me.uid);
      const other = otherUid ? profilesById[otherUid] : undefined;
      return {
        title: other?.displayName || room.name,
        subtitle: other?.isOnline ? 'Online now' : other?.bio || 'Direct message',
        avatar: other?.photoURL || '',
        isOnline: other?.isOnline,
        otherUser: other || null,
      };
    }
    if (room.type === 'public') {
      return {
        title: room.name,
        subtitle: room.description || 'Community chat room',
        avatar: room.avatarUrl,
        isOnline: undefined,
        otherUser: null,
      };
    }
    return {
      title: room.name,
      subtitle: `${room.memberIds.length} members`,
      avatar: room.avatarUrl,
      isOnline: undefined,
      otherUser: null,
    };
  };

  const filteredRooms = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => {
      const info = getRoomDisplayInfo(r);
      return (
        info.title.toLowerCase().includes(q) ||
        r.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [rooms, searchTerm, profilesById, me.uid]);

  // Unique latest status per author for top strip
  const latestStatusesByAuthor = useMemo(() => {
    const seen = new Set<string>();
    const list: StatusPost[] = [];
    for (const st of statuses) {
      if (!seen.has(st.authorId)) {
        seen.add(st.authorId);
        list.push(st);
      }
      if (list.length >= 12) break;
    }
    return list;
  }, [statuses]);

  const otherProfiles = useMemo(
    () => Object.values(profilesById).filter((p) => p.uid !== me.uid),
    [profilesById, me.uid]
  );

  // Subscribe to messages for the active room
  useEffect(() => {
    if (!activeRoom?.id) {
      setMessages([]);
      return;
    }
    setLoadingMessages(true);
    const msgPath = `rooms/${activeRoom.id}/messages`;
    const q = query(
      collection(db, 'rooms', activeRoom.id, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs: Message[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Message, 'id'>) }))
          .reverse();
        setMessages(docs);
        setLoadingMessages(false);
      },
      (err) => {
        setLoadingMessages(false);
        handleFirestoreError(err, OperationType.LIST, msgPath);
      }
    );
    return unsub;
  }, [activeRoom?.id]);

  // Auto-scroll to bottom when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRoom?.id]);

  const handleFileSelect = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const uploaded = await uploadMediaFile(file);
      setPendingUpload(uploaded);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeRoom || sending || uploading) return;
    const trimmed = draftText.trim();
    if (!trimmed && !pendingUpload) return;

    setSending(true);
    setUploadError(null);
    try {
      if (pendingUpload) {
        await sendMessageToRoom(activeRoom.id, me, {
          type: pendingUpload.mediaCategory,
          text: trimmed,
          fileUrl: pendingUpload.url,
          fileName: pendingUpload.fileName,
          fileSize: pendingUpload.fileSize,
          fileMimeType: pendingUpload.mimeType,
        });
        setPendingUpload(null);
      } else {
        await sendMessageToRoom(activeRoom.id, me, {
          type: 'text',
          text: trimmed,
        });
      }
      setDraftText('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim() || creatingGroup) return;
    setCreatingGroup(true);
    try {
      const newRoomId = await createGroupRoom(me, groupName, groupDesc, selectedMemberIds);
      setShowGroupModal(false);
      setGroupName('');
      setGroupDesc('');
      setSelectedMemberIds([]);
      onSelectRoom(newRoomId);
      setMobileShowThread(true);
    } finally {
      setCreatingGroup(false);
    }
  };

  const activeInfo = activeRoom ? getRoomDisplayInfo(activeRoom) : null;

  return (
    <div className="flex-1 flex h-full min-h-0 overflow-hidden bg-[#0B0C0E]">
      {/* Left Conversation Column */}
      <aside
        className={`${
          mobileShowThread ? 'hidden md:flex' : 'flex'
        } w-full md:w-[340px] lg:w-[370px] shrink-0 flex-col border-r border-white/[0.07] bg-[#101216] min-h-0`}
      >
        {/* Header & Search */}
        <div className="px-5 pt-5 pb-3 border-b border-white/[0.06]">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h1 className="font-display text-xl font-bold text-white tracking-tight">
              Messages
            </h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowGroupModal(true)}
                title="Create Group"
                className="min-h-[40px] px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.07] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-[#FF6B35]" />
                New Group
              </button>
              <button
                type="button"
                onClick={onOpenPeopleTab}
                title="Find Friends"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search chats or messages"
              className="w-full bg-[#171A20] border border-white/[0.07] focus:border-[#FF6B35]/60 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors"
            />
          </div>
        </div>

        {/* Horizontal Status Strip */}
        <div className="px-4 py-3.5 border-b border-white/[0.06]">
          <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => onOpenStatusTab()}
              className="flex flex-col items-center gap-1.5 shrink-0 group cursor-pointer"
            >
              <div className="w-12 h-12 rounded-full border border-dashed border-[#FF6B35]/70 bg-[#FF6B35]/10 group-hover:bg-[#FF6B35]/20 flex items-center justify-center text-[#FF6B35] transition-colors">
                <Plus className="w-5 h-5" />
              </div>
              <span className="text-[11px] text-zinc-400 group-hover:text-zinc-200 max-w-[56px] truncate">
                My Status
              </span>
            </button>

            {latestStatusesByAuthor.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onOpenStatusTab(st.id)}
                className="flex flex-col items-center gap-1.5 shrink-0 group cursor-pointer"
              >
                <Avatar src={st.authorPhoto} name={st.authorName} size="md" ring />
                <span className="text-[11px] text-zinc-400 group-hover:text-zinc-200 max-w-[56px] truncate">
                  {st.authorId === me.uid ? 'You' : st.authorName.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Conversations List */}
        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
          {filteredRooms.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-zinc-400 mb-4">No conversations found.</p>
              <button
                type="button"
                onClick={onOpenPeopleTab}
                className="px-4 py-2 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Browse People
              </button>
            </div>
          ) : (
            filteredRooms.map((room) => {
              const info = getRoomDisplayInfo(room);
              const isSelected = activeRoom?.id === room.id;
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    onSelectRoom(room.id);
                    setMobileShowThread(true);
                  }}
                  className={`w-full px-5 py-3.5 flex items-center gap-3.5 text-left transition-colors cursor-pointer min-h-[68px] ${
                    isSelected
                      ? 'bg-[#1A1D24]'
                      : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <Avatar
                    src={info.avatar}
                    name={info.title}
                    size="md"
                    isOnline={info.isOnline}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          isSelected ? 'text-white' : 'text-zinc-200'
                        }`}
                      >
                        {info.title}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                        {formatRelativeTime(room.lastMessageAt)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {room.type !== 'dm' && room.lastMessageSender
                        ? `${room.lastMessageSender}: ${room.lastMessageText}`
                        : room.lastMessageText}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Active Chat Thread */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void handleFileSelect(dropped);
        }}
        className={`${
          mobileShowThread ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 min-h-0 relative bg-[#0B0C0E]`}
      >
        {activeRoom && activeInfo ? (
          <>
            {/* Chat Thread Header */}
            <header className="h-[72px] shrink-0 px-4 sm:px-6 border-b border-white/[0.07] bg-[#101216]/90 backdrop-blur-md flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  aria-label="Back to messages"
                  className="md:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <Avatar
                  src={activeInfo.avatar}
                  name={activeInfo.title}
                  size="md"
                  isOnline={activeInfo.isOnline}
                />
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-white truncate">
                    {activeInfo.title}
                  </h2>
                  <p className="text-xs text-zinc-400 truncate">
                    {activeInfo.subtitle}
                  </p>
                </div>
              </div>

              {/* Call Action Controls */}
              <div className="flex items-center gap-2 shrink-0">
                {activeInfo.otherUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartCall(activeRoom, activeInfo.otherUser!, 'voice')}
                      title="Voice Call"
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#1A1D24] hover:bg-[#242934] border border-white/[0.08] text-zinc-200 hover:text-white inline-flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Phone className="w-4 h-4 text-[#FF6B35]" />
                      <span className="hidden sm:inline">Voice</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(activeRoom, activeInfo.otherUser!, 'video')}
                      title="Video Call"
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white inline-flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Video className="w-4 h-4" />
                      <span className="hidden sm:inline">Video Call</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenPeopleTab}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#1A1D24] hover:bg-[#242934] border border-white/[0.08] text-zinc-300 hover:text-white inline-flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#FF6B35]" />
                    Call a Friend
                  </button>
                )}
              </div>
            </header>

            {/* Messages Stream */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-4">
              {loadingMessages ? (
                <div className="space-y-4 max-w-xl">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-14 rounded-2xl bg-white/[0.04] animate-pulse w-2/3"
                    />
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <Avatar
                    src={activeInfo.avatar}
                    name={activeInfo.title}
                    size="xl"
                    className="mb-4"
                  />
                  <h3 className="font-display text-lg font-semibold text-white">
                    Say hi in {activeInfo.title}
                  </h3>
                  <p className="text-sm text-zinc-400 mt-1 max-w-sm">
                    Send a message, drop a photo or video, share files up to 25 MB, or start a live call.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === me.uid;
                  return (
                    <div
                      key={msg.id}
                      className={`group flex items-end gap-2.5 ${
                        isMine ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isMine && (
                        <Avatar
                          src={msg.senderPhoto}
                          name={msg.senderName}
                          size="xs"
                          className="mb-1"
                        />
                      )}

                      <div
                        className={`max-w-[82%] sm:max-w-[68%] flex flex-col ${
                          isMine ? 'items-end' : 'items-start'
                        }`}
                      >
                        {!isMine && activeRoom.type !== 'dm' && (
                          <span className="text-[11px] font-medium text-zinc-400 mb-1 ml-1">
                            {msg.senderName}
                          </span>
                        )}

                        <div
                          className={`relative rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                            isMine
                              ? 'bg-[#FF6B35] text-white rounded-br-md'
                              : 'bg-[#171A20] border border-white/[0.07] text-zinc-100 rounded-bl-md'
                          }`}
                        >
                          {/* Image attachment */}
                          {msg.type === 'image' && msg.fileUrl && (
                            <button
                              type="button"
                              onClick={() => setLightboxImage(msg.fileUrl || null)}
                              className="block mb-2 rounded-xl overflow-hidden bg-black/30 cursor-pointer"
                            >
                              <img
                                src={msg.fileUrl}
                                alt={msg.fileName || 'Shared image'}
                                referrerPolicy="no-referrer"
                                className="max-h-72 max-w-full object-cover rounded-xl"
                              />
                            </button>
                          )}

                          {/* Video attachment (watch inline!) */}
                          {msg.type === 'video' && msg.fileUrl && (
                            <div className="mb-2 rounded-xl overflow-hidden bg-black max-w-sm">
                              <video
                                src={msg.fileUrl}
                                controls
                                playsInline
                                preload="metadata"
                                className="max-h-72 w-full rounded-xl"
                              />
                            </div>
                          )}

                          {/* Generic file or audio attachment */}
                          {msg.type === 'file' && msg.fileUrl && (
                            <div className="mb-1.5">
                              {msg.fileMimeType?.startsWith('audio/') ? (
                                <audio controls src={msg.fileUrl} className="max-w-full h-10" />
                              ) : (
                                <a
                                  href={msg.fileUrl}
                                  download={msg.fileName || 'file'}
                                  className={`flex items-center gap-3 p-3 rounded-xl transition-colors ${
                                    isMine
                                      ? 'bg-black/20 hover:bg-black/30 text-white'
                                      : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100'
                                  }`}
                                >
                                  <FileText className="w-5 h-5 shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold truncate">
                                      {msg.fileName || 'Attachment'}
                                    </p>
                                    <p className="text-[11px] opacity-75 font-mono tabular-nums">
                                      {formatFileSize(msg.fileSize)}
                                    </p>
                                  </div>
                                  <Download className="w-4 h-4 shrink-0" />
                                </a>
                              )}
                            </div>
                          )}

                          {/* Shared Reel (playable inline in chat!) */}
                          {msg.type === 'reel' && msg.reelVideoId && (
                            <div className="mb-2 w-[260px] sm:w-[300px] rounded-xl overflow-hidden bg-black border border-white/10">
                              {playingReelMsgId === msg.id ? (
                                <iframe
                                  src={`https://www.youtube.com/embed/${msg.reelVideoId}?autoplay=1&rel=0&modestbranding=1`}
                                  title={msg.reelTitle || 'Shared Reel'}
                                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                  allowFullScreen
                                  className="w-full aspect-[9/14]"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPlayingReelMsgId(msg.id)}
                                  className="relative w-full aspect-video bg-[#13151A] flex items-center justify-center group cursor-pointer"
                                >
                                  <img
                                    src={`https://i.ytimg.com/vi/${msg.reelVideoId}/hqdefault.jpg`}
                                    alt={msg.reelTitle || 'Shared reel thumbnail'}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-between p-3 text-left">
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/90">
                                      <Film className="w-3.5 h-3.5 text-[#FF6B35]" />
                                      Chattrix Reel
                                    </span>
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-xs font-semibold text-white line-clamp-2">
                                        {msg.reelTitle || 'Watch shared video'}
                                      </p>
                                      <span className="w-9 h-9 rounded-full bg-[#FF6B35] text-white flex items-center justify-center shrink-0">
                                        <Play className="w-4 h-4 fill-current ml-0.5" />
                                      </span>
                                    </div>
                                  </div>
                                </button>
                              )}
                            </div>
                          )}

                          {/* Call log */}
                          {msg.type === 'call' && (
                            <div className="flex items-center gap-2 text-xs font-medium">
                              <Phone className="w-3.5 h-3.5" />
                              <span>{msg.text}</span>
                            </div>
                          )}

                          {/* Text content */}
                          {msg.type !== 'call' && msg.text && (
                            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 mt-1 px-1">
                          <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                            {formatMessageTime(msg.createdAt)}
                          </span>
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => void deleteMessageFromRoom(activeRoom.id, msg.id)}
                              title="Delete message"
                              className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 transition-opacity cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Drag-and-drop overlay */}
            {isDragging && (
              <div className="absolute inset-0 z-20 bg-[#0B0C0E]/85 backdrop-blur-sm border-2 border-dashed border-[#FF6B35] m-4 rounded-2xl flex flex-col items-center justify-center pointer-events-none">
                <Paperclip className="w-10 h-10 text-[#FF6B35] mb-3" />
                <p className="font-display text-lg font-semibold text-white">
                  Drop photo, video, or file to share
                </p>
                <p className="text-xs text-zinc-400 mt-1">Up to 25 MB</p>
              </div>
            )}

            {/* Composer Area */}
            <div className="shrink-0 p-3 sm:p-4 border-t border-white/[0.07] bg-[#101216]">
              {uploadError && (
                <div className="mb-2.5 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 flex items-center justify-between gap-2">
                  <span>{uploadError}</span>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    className="text-red-200 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {pendingUpload && (
                <div className="mb-2.5 px-3.5 py-2.5 rounded-xl bg-[#1A1D24] border border-white/[0.08] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {pendingUpload.mediaCategory === 'image' ? (
                      <img
                        src={pendingUpload.url}
                        alt={pendingUpload.fileName}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                    ) : pendingUpload.mediaCategory === 'video' ? (
                      <div className="w-10 h-10 rounded-lg bg-[#FF6B35]/15 text-[#FF6B35] flex items-center justify-center shrink-0">
                        <Film className="w-5 h-5" />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-white/[0.06] text-zinc-300 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">
                        {pendingUpload.fileName}
                      </p>
                      <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                        {formatFileSize(pendingUpload.fileSize)} · Ready to send
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingUpload(null)}
                    aria-label="Remove attachment"
                    className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSend} className="flex items-end gap-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*,audio/*,.pdf,.txt,.csv,.zip,.docx,.xlsx,.pptx"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileSelect(file);
                    e.target.value = '';
                  }}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  title="Attach photo, video, or file"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1A1D24] hover:bg-[#242934] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {uploading ? (
                    <span className="w-4 h-4 border-2 border-[#FF6B35] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Paperclip className="w-4 h-4" />
                  )}
                </button>

                <div className="flex-1 bg-[#171A20] border border-white/[0.08] focus-within:border-[#FF6B35]/60 rounded-xl px-3.5 py-2.5 transition-colors">
                  <textarea
                    rows={1}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={
                      pendingUpload
                        ? 'Add a caption (optional)...'
                        : `Message ${activeInfo.title}...`
                    }
                    className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none resize-none max-h-28"
                  />
                </div>

                <button
                  type="submit"
                  disabled={sending || uploading || (!draftText.trim() && !pendingUpload)}
                  aria-label="Send message"
                  className="min-h-[44px] px-4 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] disabled:opacity-40 text-white font-semibold text-sm inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <ImageIcon className="w-10 h-10 text-zinc-600 mb-3" />
            <h2 className="font-display text-lg font-semibold text-white">
              Select a conversation
            </h2>
            <p className="text-sm text-zinc-400 mt-1">
              Choose a room from the sidebar or discover friends to chat with.
            </p>
          </div>
        )}
      </section>

      {/* Lightbox for Fullscreen Image Preview */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close image preview"
            className="absolute top-5 right-5 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full screen preview"
            referrerPolicy="no-referrer"
            className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain"
          />
        </div>
      )}

      {/* New Group Modal */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#13151A] border border-white/10 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Create a Group Chat
              </h2>
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Group Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Weekend Hangout"
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Description (optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Share reels, voice notes, and plans"
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-2">
                  Add Friends ({selectedMemberIds.length} selected)
                </label>
                <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                  {otherProfiles.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-2">
                      You can still create the group now — more friends will appear as they sign in.
                    </p>
                  ) : (
                    otherProfiles.map((p) => {
                      const checked = selectedMemberIds.includes(p.uid);
                      return (
                        <button
                          key={p.uid}
                          type="button"
                          onClick={() =>
                            setSelectedMemberIds((prev) =>
                              checked ? prev.filter((id) => id !== p.uid) : [...prev, p.uid]
                            )
                          }
                          className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            checked
                              ? 'bg-[#FF6B35]/15 border-[#FF6B35]/50 text-white'
                              : 'bg-[#1A1D24] border-white/[0.06] text-zinc-300 hover:bg-white/[0.06]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={p.photoURL} name={p.displayName} size="xs" />
                            <span className="text-xs font-medium truncate">{p.displayName}</span>
                          </div>
                          <span className="text-[11px] font-medium shrink-0">
                            {checked ? 'Added' : 'Add'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGroupModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingGroup || !groupName.trim()}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {creatingGroup ? 'Creating...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
