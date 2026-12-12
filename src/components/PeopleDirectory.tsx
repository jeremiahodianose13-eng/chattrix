import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  MessageSquare,
  Phone,
  Search,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { updateMyProfile } from '../lib/chatService';
import { formatRelativeTime } from '../lib/format';
import { uploadMediaFile } from '../lib/upload';
import { LIMITS, type CallType, type PublicProfile } from '../types';
import { Avatar } from './Avatar';

interface PeopleDirectoryProps {
  me: PublicProfile;
  profiles: PublicProfile[];
  onMessageFriend: (friend: PublicProfile) => Promise<void>;
  onCallFriend: (friend: PublicProfile, callType: CallType) => Promise<void>;
}

export function PeopleDirectory({
  me,
  profiles,
  onMessageFriend,
  onCallFriend,
}: PeopleDirectoryProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'online'>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Edit My Profile modal
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [visibility, setVisibility] = useState<'public' | 'hidden'>(me.visibility);
  const [photoURL, setPhotoURL] = useState(me.photoURL);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const others = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles
      .filter((p) => p.uid !== me.uid)
      .filter((p) => (filterMode === 'online' ? p.isOnline : true))
      .filter((p) =>
        q
          ? p.displayName.toLowerCase().includes(q) ||
            p.bio.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
  }, [profiles, me.uid, search, filterMode]);

  const handleOpenEdit = () => {
    setDisplayName(me.displayName);
    setBio(me.bio);
    setVisibility(me.visibility);
    setPhotoURL(me.photoURL);
    setEditing(true);
  };

  const handleAvatarUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    setUploadingPhoto(true);
    try {
      const res = await uploadMediaFile(file);
      setPhotoURL(res.url);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !displayName.trim()) return;
    setSaving(true);
    try {
      await updateMyProfile(me.uid, {
        displayName,
        bio,
        visibility,
        photoURL,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-y-auto bg-[#0B0C0E]">
      {/* Header */}
      <header className="shrink-0 px-6 lg:px-10 py-6 border-b border-white/[0.07] bg-[#101216] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            People on Chattrix
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Start a direct message, place a voice or video call, or customize your profile.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenEdit}
          className="min-h-[42px] px-4 rounded-xl bg-[#1A1D24] hover:bg-[#232733] border border-white/10 text-sm font-medium text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Edit3 className="w-4 h-4 text-[#FF6B35]" />
          Edit My Profile
        </button>
      </header>

      <div className="max-w-6xl w-full mx-auto px-6 lg:px-10 py-8 space-y-8">
        {/* My Profile Summary Strip */}
        <div className="rounded-2xl bg-[#13151A] border border-white/[0.07] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Avatar src={me.photoURL} name={me.displayName} size="lg" isOnline={me.isOnline} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-white truncate">
                  {me.displayName}
                </h2>
                <span className="text-xs text-zinc-500">· You</span>
              </div>
              <p className="text-sm text-zinc-400 mt-0.5 truncate">{me.bio}</p>
            </div>
          </div>

          <div className="text-xs text-zinc-400 shrink-0">
            Directory visibility:{' '}
            <span className="text-zinc-200 font-medium capitalize">{me.visibility}</span>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search friends by name or bio"
              className="w-full bg-[#13151A] border border-white/[0.08] focus:border-[#FF6B35]/60 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#13151A] border border-white/[0.07] rounded-xl self-start">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === 'all' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              All People
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('online')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === 'online' ? 'bg-[#FF6B35] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Online Now
            </button>
          </div>
        </div>

        {/* Friends Grid */}
        {others.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.07] bg-[#13151A] p-10 text-center">
            <h3 className="font-display text-lg font-semibold text-white">
              Invite friends to Chattrix
            </h3>
            <p className="text-sm text-zinc-400 mt-1.5 max-w-md mx-auto">
              As soon as your friends sign in with Google, they will appear right here for instant DMs, voice calls, and video calls. Meanwhile, jump into Chattrix Lounge!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {others.map((person) => (
              <div
                key={person.uid}
                className="rounded-2xl bg-[#13151A] border border-white/[0.07] p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  <Avatar
                    src={person.photoURL}
                    name={person.displayName}
                    size="md"
                    isOnline={person.isOnline}
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-base font-semibold text-white truncate">
                      {person.displayName}
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {person.isOnline
                        ? 'Online now'
                        : `Active ${formatRelativeTime(person.lastSeen)}`}
                    </p>
                    <p className="text-xs text-zinc-400 mt-2 line-clamp-2 leading-relaxed">
                      {person.bio || "Let's be friends on Chattrix."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-white/[0.06]">
                  <button
                    type="button"
                    disabled={busyUid === person.uid}
                    onClick={async () => {
                      setBusyUid(person.uid);
                      try {
                        await onMessageFriend(person);
                      } finally {
                        setBusyUid(null);
                      }
                    }}
                    className="flex-1 min-h-[40px] rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Message
                  </button>

                  <button
                    type="button"
                    disabled={busyUid === person.uid}
                    onClick={async () => {
                      setBusyUid(person.uid);
                      try {
                        await onCallFriend(person, 'voice');
                      } finally {
                        setBusyUid(null);
                      }
                    }}
                    title="Voice Call"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-[#1A1D24] hover:bg-[#232733] border border-white/[0.08] text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4 text-[#FF6B35]" />
                  </button>

                  <button
                    type="button"
                    disabled={busyUid === person.uid}
                    onClick={async () => {
                      setBusyUid(person.uid);
                      try {
                        await onCallFriend(person, 'video');
                      } finally {
                        setBusyUid(null);
                      }
                    }}
                    title="Video Call"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-[#1A1D24] hover:bg-[#232733] border border-white/[0.08] text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-[#FF6B35]" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#13151A] border border-white/10 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Edit Your Profile
              </h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex items-center gap-4">
                <Avatar src={photoURL} name={displayName || me.displayName} size="lg" />
                <div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAvatarUpload(f);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-[#1A1D24] hover:bg-white/10 border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#FF6B35]" />
                    {uploadingPhoto ? 'Uploading...' : 'Change Photo'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.DISPLAY_NAME}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Bio
                </label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.BIO}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[#1A1D24] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#FF6B35] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Discoverability
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibility('public')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-medium cursor-pointer ${
                      visibility === 'public'
                        ? 'bg-[#FF6B35]/15 border-[#FF6B35] text-white'
                        : 'bg-[#1A1D24] border-white/10 text-zinc-400'
                    }`}
                  >
                    Public (Friends can find you)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('hidden')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-medium cursor-pointer ${
                      visibility === 'hidden'
                        ? 'bg-[#FF6B35]/15 border-[#FF6B35] text-white'
                        : 'bg-[#1A1D24] border-white/10 text-zinc-400'
                    }`}
                  >
                    Hidden
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 text-sm text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingPhoto}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
