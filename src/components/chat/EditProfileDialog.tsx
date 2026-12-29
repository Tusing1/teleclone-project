import { replacedAvatarPath } from '@/lib/profileMedia';
import { useState, useEffect, useRef } from 'react';
import { Camera, Loader2, Check, Phone } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Avatar } from './Avatar';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { StudyDetailsForm } from './StudyDetailsForm';
import { emptyStudyDetails, readStudyDetails, studyDetailsError, type StudyDetails } from '@/lib/studyDetails';
import type { Json } from '@/integrations/supabase/types';
import type { Profile } from '@/types/chat';
import { pictureError, uploadProfilePicture } from '@/lib/profilePicture';

import { availableInterests } from '@/lib/interests';

interface EditProfileDialogProps {
  open: boolean;
  onClose: () => void;
}

export function EditProfileDialog({ open, onClose }: EditProfileDialogProps) {
  const { profile, user, refreshProfile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [preview, setPreview] = useState<string>();
  const original = useRef<{ profile: Profile; studies: StudyDetails }>();
  const uploaded = useRef<{ owner: string; file: File; url: string }>();
  const [interests, setInterests] = useState<string[]>([]);
  const [choosingInterests, setChoosingInterests] = useState(false);
  const [studies, setStudies] = useState(emptyStudyDetails);

  const [saving, setSaving] = useState(false);
  const shownInterests = choosingInterests ? availableInterests : interests.map(name => availableInterests.find(interest => interest.name === name) || { id: name, name, emoji: '' });

  useEffect(() => {
    if (!open || !user || original.current?.profile.user_id !== user.id) {
      original.current = undefined;
      uploaded.current = undefined;
      setPhoto(undefined);
    }
    // Returning from the Android photo picker may refresh the session. Keep unsaved edits.
    if (open && profile && profile.user_id === user?.id && !original.current) {
      const details = readStudyDetails(profile.study_details) || readStudyDetails(user?.user_metadata?.study_details) || emptyStudyDetails();
      original.current = { profile, studies: details };
      setFullName(profile.full_name || '');
      setUsername(profile.username || '');
      setBio(profile.bio || '');
      setPhoneNumber(profile.phone_number || '');
      setInterests(profile.interests || []);
      setStudies(details);
    }
  }, [open, profile, user]);

  useEffect(() => {
    if (!photo) { setPreview(undefined); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || saving) return;
    const invalid = pictureError(file);
    if (invalid) { toast.error(invalid); return; }
    uploaded.current = undefined;
    setPhoto(file);
  };

  const toggleInterest = (interest: string) => {
    setInterests(prev =>
      prev.includes(interest)
        ? prev.filter(i => i !== interest)
        : prev.length < 10
          ? [...prev, interest]
          : prev
    );
  };

  const handleSave = async () => {
    const before = original.current;
    if (saving || !user || !before || before.profile.user_id !== user.id) return;
    if (!navigator.onLine) { toast.error('No internet. Reconnect to save your profile.'); return; }
    const previous = before.profile;
    const interestsChanged = JSON.stringify(interests) !== JSON.stringify(previous.interests || []);
    const studiesChanged = !!(studies.course || studies.qualification) && JSON.stringify(studies) !== JSON.stringify(before.studies);

    // Validate username
    if (!username.trim()) {
      toast.error('Username is required');
      return;
    }

    if (username.length < 3) {
      toast.error('Username must be at least 3 characters');
      return;
    }

    if (interestsChanged && interests.length < 3) {
      toast.error('Please select at least 3 interests');
      return;
    }

    setSaving(true);

    try {
      if (studiesChanged) {
        const invalid = studyDetailsError(studies);
        if (invalid) throw new Error(invalid);
        const { error: metadataError } = await supabase.auth.updateUser({ data: { study_details: studies } });
        if (metadataError) throw metadataError;
      }
      if (photo && (uploaded.current?.owner !== user.id || uploaded.current.file !== photo)) {
        uploaded.current = { owner: user.id, file: photo, url: await uploadProfilePicture(user.id, photo) };
      }
      const changes = {
        ...(fullName !== (previous.full_name || '') && { full_name: fullName.trim() || null }),
        ...(username !== previous.username && { username: username.trim() }),
        ...(bio !== (previous.bio || '') && { bio: bio.trim() || null }),
        ...(phoneNumber !== (previous.phone_number || '') && { phone_number: phoneNumber.trim() || null }),
        ...(photo && { avatar_url: uploaded.current.url }),
        ...(interestsChanged && { interests }),
        ...(studiesChanged && Object.prototype.hasOwnProperty.call(previous, 'study_details') && { study_details: studies as unknown as Json }),
      };
      if (Object.keys(changes).length) {
        const { data, error } = await supabase.from('profiles').update(changes).eq('user_id', user.id).select('*').single();
        if (error) throw error;
        if (!data || data.user_id !== user.id || (photo && data.avatar_url !== changes.avatar_url)) {
          throw new Error('Your profile change was not saved. Please save again.');
        }
        await refreshProfile(data as Profile);
      }

      toast.success('Profile updated!');
      if (studiesChanged && !Object.prototype.hasOwnProperty.call(previous, 'study_details')) toast.info('Study details saved to your account.');
      onClose();
    } catch (error) {
      if (!navigator.onLine) {
        toast.error('No internet. Reconnect to save your profile.');
      } else if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
        toast.error('Username already taken');
      } else {
        toast.error(error instanceof Error ? error.message : 'Failed to update profile');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Profile</DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Avatar Section */}
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              <Avatar
                src={preview || profile?.avatar_url}
                name={fullName || username || 'User'}
                size="xl"
                className="w-24 h-24"
              />
              <button
                onClick={handleAvatarClick}
                aria-label="Choose profile picture"
                disabled={saving || !profile}
                className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg hover:bg-primary/90 transition-colors"
              >
                {saving && photo ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Camera className="h-4 w-4" />
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {photo ? 'Tap Save Profile to update your picture' : 'Tap the camera to change your picture'}
              {photo && user && replacedAvatarPath(profile?.avatar_url, null, user.id) && (
                <span className="block mt-1 max-w-xs text-center">Your previous picture will still be visible to people who have its link.</span>
              )}
            </p>
          </div>

          {/* Form Fields */}
          <div className="space-y-4">
            {/* Email (read-only) */}
            {user?.email && (
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  value={user.email}
                  disabled
                  className="bg-muted text-muted-foreground cursor-not-allowed"
                />
                <p className="text-xs text-muted-foreground">
                  This is the email you used to register
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="fullName">Display Name</Label>
              <Input
                id="fullName"
                placeholder="Your display name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={50}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">@</span>
                <Input
                  id="username"
                  placeholder="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  className="pl-8"
                  maxLength={30}
                />
              </div>
            </div>

            {profile?.phone_number && <div className="space-y-2">
              <p className="text-sm">Phone discovery is off. Your saved number is private.</p>
              <Button type="button" variant="outline" onClick={()=>setPhoneNumber(phoneNumber?'':profile.phone_number || '')}>
                <Phone className="h-4 w-4"/>{phoneNumber?'Remove my saved number':'Undo removal'}
              </Button>
            </div>}

            <div className="space-y-2">
              <Label htmlFor="bio">Bio</Label>
              <Textarea
                id="bio"
                placeholder="Tell others about yourself..."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={200}
                rows={3}
              />
              <p className="text-xs text-muted-foreground text-right">
                {bio.length}/200
              </p>
            </div>
          </div>

          {/* Interests Section */}
          <StudyDetailsForm value={studies} onChange={setStudies} />
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Your interests</Label>
              <Button type="button" variant="ghost" size="sm" onClick={() => setChoosingInterests(value => !value)}>{choosingInterests ? 'Done choosing' : 'Edit interests'}</Button>
              <span className={cn(
                "text-xs",
                interests.length < 3 ? "text-amber-500 font-medium" : "text-muted-foreground"
              )}>
                {interests.length}/10 selected {interests.length < 3 && `(min 3)`}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Choose interests to help find better matches
            </p>
            <div className="flex flex-wrap gap-2">
              {shownInterests.map((interest) => {
                const isSelected = interests.includes(interest.name);
                return (
                  <button
                    key={interest.id}
                    onClick={() => toggleInterest(interest.name)}
                    className={cn(
                      "px-3 py-1.5 rounded-full text-sm font-medium transition-all flex items-center gap-1.5",
                      isSelected
                        ? "bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow-md"
                        : "bg-secondary hover:bg-secondary/80 text-foreground"
                    )}
                  >
                    <span>{interest.emoji}</span>
                    <span>{interest.name}</span>
                    {isSelected && <Check className="h-3 w-3" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="sticky bottom-0 flex gap-3 bg-background py-2">
            <Button variant="outline" disabled={saving} onClick={onClose} className="flex-1">
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || !profile}
              className="flex-1 bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-600 hover:to-purple-700"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Profile'
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
