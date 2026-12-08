import { useState, useEffect } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { useLanguage } from '../../../context/LanguageContext';
import { userService } from '../../../services/api';
import { mediaService, preloadImage } from '../../../services/mediaService';
import { UserProfile } from '../../../types';

interface UseEditProfileFormProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  onProfileUpdated?: (updated: UserProfile) => void;
}

export const useEditProfileForm = ({
  isOpen,
  onClose,
  profile,
  onProfileUpdated,
}: UseEditProfileFormProps) => {
  const { user: currentUser, refreshUserProfile, updateUser } = useAuth();
  const toast = useToast();
  const { language } = useLanguage();
  const isEn = language === 'en';

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverError, setCoverError] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('MALE');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [selectedHobbies, setSelectedHobbies] = useState<string[]>([]);

  const [showUrlInputs, setShowUrlInputs] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const names = (profile?.fullName || currentUser?.fullName || '').split(' ');
      setFirstName(profile?.firstName || names.slice(1).join(' ') || '');
      setLastName(profile?.lastName || names[0] || '');
      setMiddleName(profile?.middleName || '');
      setBio(profile?.bio || currentUser?.bio || '');
      setAvatarUrl(profile?.avatarUrl || currentUser?.avatar || '');
      setCoverUrl(profile?.coverUrl || '');
      setCoverError(false);
      setGender(profile?.gender || 'MALE');
      setLocation(profile?.location || '');
      setWebsite(profile?.website || '');

      if (profile?.dateOfBirth) {
        const dobStr = typeof profile.dateOfBirth === 'string' ? profile.dateOfBirth.split('T')[0] : '';
        setDateOfBirth(dobStr);
      } else {
        setDateOfBirth('');
      }

      // Load saved hobbies
      try {
        const uId = currentUser?.id || 'default';
        const saved = localStorage.getItem(`user_hobbies_${uId}`);
        if (saved) {
          setSelectedHobbies(JSON.parse(saved));
        } else {
          setSelectedHobbies(['🎧 Nghe nhạc', '✈️ Du lịch', '💻 Lập trình']);
        }
      } catch {
        setSelectedHobbies(['🎧 Nghe nhạc', '✈️ Du lịch', '💻 Lập trình']);
      }
    }
  }, [isOpen, profile, currentUser]);

  const calculateAge = (dobString: string): number => {
    if (!dobString) return 0;
    const dob = new Date(dobString);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age--;
    }
    return age;
  };

  const [selectedCropFile, setSelectedCropFile] = useState<File | null>(null);
  const [cropMode, setCropMode] = useState<'avatar' | 'cover' | null>(null);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedCropFile(file);
    setCropMode('avatar');
    if (e.target) e.target.value = '';
  };

  const handleCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedCropFile(file);
    setCropMode('cover');
    if (e.target) e.target.value = '';
  };

  // Đóng cropper ngay; ảnh được tải lên ở nền
  const handleCropComplete = (croppedFile: File) => {
    const mode = cropMode;
    setSelectedCropFile(null);
    setCropMode(null);
    if (mode === 'avatar') void performAvatarUpload(croppedFile);
    else if (mode === 'cover') void performCoverUpload(croppedFile);
  };

  const handleCropClose = () => {
    setSelectedCropFile(null);
    setCropMode(null);
  };

  const performAvatarUpload = async (file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const prevAvatar = avatarUrl;
    setAvatarUrl(previewUrl);
    setUploadingAvatar(true);
    toast.showInfo((isEn ? 'Uploading profile picture...' : 'Đang tải ảnh đại diện lên...'));
    try {
      const media = await mediaService.uploadMedia(file, 'avatars');
      if (media && media.fileUrl) {
        await preloadImage(media.fileUrl);
        setAvatarUrl(media.fileUrl);
        toast.showSuccess((isEn ? 'Profile picture uploaded!' : 'Đã tải ảnh đại diện lên thành công!'));
      } else {
        setAvatarUrl(prevAvatar);
      }
    } catch (err: any) {
      setAvatarUrl(prevAvatar);
      toast.showError((isEn ? 'Failed to upload profile picture: ' : 'Tải ảnh đại diện thất bại: ') + (err.response?.data?.message || err.message));
    } finally {
      setUploadingAvatar(false);
      URL.revokeObjectURL(previewUrl);
    }
  };

  const performCoverUpload = async (file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const prevCover = coverUrl;
    setCoverUrl(previewUrl);
    setCoverError(false);
    setUploadingCover(true);
    toast.showInfo((isEn ? 'Uploading cover photo...' : 'Đang tải ảnh bìa lên...'));
    try {
      const media = await mediaService.uploadMedia(file, 'covers');
      if (media && media.fileUrl) {
        await preloadImage(media.fileUrl);
        setCoverUrl(media.fileUrl);
        setCoverError(false);
        toast.showSuccess((isEn ? 'Cover photo uploaded!' : 'Đã tải ảnh bìa lên thành công!'));
      } else {
        setCoverUrl(prevCover);
      }
    } catch (err: any) {
      setCoverUrl(prevCover);
      toast.showError((isEn ? 'Failed to upload cover photo: ' : 'Tải ảnh bìa thất bại: ') + (err.response?.data?.message || err.message));
    } finally {
      setUploadingCover(false);
      URL.revokeObjectURL(previewUrl);
    }
  };

  const toggleHobby = (hobby: string) => {
    setSelectedHobbies((prev) =>
      prev.includes(hobby) ? prev.filter((h) => h !== hobby) : [...prev, hobby]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingAvatar || uploadingCover) {
      toast.showInfo((isEn ? 'Your image is still uploading. Please wait a moment, then save.' : 'Ảnh đang được tải lên, vui lòng đợi trong giây lát rồi lưu.'));
      return;
    }
    if (dateOfBirth) {
      const age = calculateAge(dateOfBirth);
      if (age < 13) {
        toast.showError((isEn ? 'You must be at least 13 years old to use this service.' : 'Bạn phải từ 13 tuổi trở lên để sử dụng dịch vụ.'));
        return;
      }
    }

    setIsSaving(true);
    try {
      const updated = await userService.updateMyProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        middleName: middleName.trim() || undefined,
        bio: bio.trim() || undefined,
        avatarUrl: avatarUrl.trim() || undefined,
        coverUrl: coverUrl.trim() || undefined,
        location: location.trim() || undefined,
        website: website.trim() || undefined,
        gender,
        dateOfBirth: dateOfBirth || undefined,
      });

      // Save hobbies to localStorage
      try {
        const uId = currentUser?.id || 'default';
        localStorage.setItem(`user_hobbies_${uId}`, JSON.stringify(selectedHobbies));
      } catch {}

      const fullNewName = `${lastName} ${middleName ? middleName + ' ' : ''}${firstName}`.trim();
      updateUser?.({
        fullName: fullNewName,
        avatar: avatarUrl.trim() || currentUser?.avatar || '',
        bio: bio.trim(),
        coverUrl: coverUrl.trim() || undefined,
      });
      refreshUserProfile?.();

      if (onProfileUpdated && updated) {
        onProfileUpdated(updated);
      }

      toast.showSuccess((isEn ? 'Profile updated!' : 'Cập nhật hồ sơ cá nhân thành công!'));
      onClose();
    } catch (err: any) {
      toast.showError((isEn ? 'Update failed: ' : 'Cập nhật thất bại: ') + (err.response?.data?.message || err.message));
    } finally {
      setIsSaving(false);
    }
  };

  return {
    currentUser,
    firstName,
    setFirstName,
    lastName,
    setLastName,
    middleName,
    setMiddleName,
    bio,
    setBio,
    avatarUrl,
    setAvatarUrl,
    coverUrl,
    setCoverUrl,
    coverError,
    setCoverError,
    dateOfBirth,
    setDateOfBirth,
    gender,
    setGender,
    location,
    setLocation,
    website,
    setWebsite,
    selectedHobbies,
    showUrlInputs,
    setShowUrlInputs,
    uploadingAvatar,
    uploadingCover,
    isSaving,
    selectedCropFile,
    cropMode,
    handleCropComplete,
    handleCropClose,
    handleAvatarUpload,
    handleCoverUpload,
    toggleHobby,
    handleSave,
  };
};
