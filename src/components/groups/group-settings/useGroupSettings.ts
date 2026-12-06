import { useState, useEffect, useRef } from 'react';
import { GroupResponse, groupService } from '../../../services/groupService';
import { mediaService, preloadImage } from '../../../services/mediaService';
import { useToast } from '../../../context/ToastContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useConfirm } from '../../../context/ConfirmContext';

interface UseGroupSettingsProps {
  group: GroupResponse;
  onUpdated: (group: GroupResponse) => void;
  onDeleted: () => void;
}

export const useGroupSettings = ({ group, onUpdated, onDeleted }: UseGroupSettingsProps) => {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description || '');
  const [privacy, setPrivacy] = useState<'PUBLIC' | 'PRIVATE'>(group.privacy);
  const [rules, setRules] = useState(group.rules || '');
  const [coverUrl, setCoverUrl] = useState(group.coverUrl || '');
  const [postApprovalRequired, setPostApprovalRequired] = useState(Boolean(group.postApprovalRequired));
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const { language } = useLanguage();
  const isEn = language === 'en';
  const { confirm } = useConfirm();
  const canEditSettings = Boolean(group.isAdmin);

  useEffect(() => {
    setName(group.name);
    setDescription(group.description || '');
    setPrivacy(group.privacy);
    setRules(group.rules || '');
    setCoverUrl(group.coverUrl || '');
    setPostApprovalRequired(Boolean(group.postApprovalRequired));
  }, [group]);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (coverInputRef.current) coverInputRef.current.value = '';
    // Hiện ngay ảnh xem trước, upload chạy nền
    const previewUrl = URL.createObjectURL(file);
    const prevCover = coverUrl;
    setCoverUrl(previewUrl);
    setUploadingCover(true);
    try {
      const media = await mediaService.uploadMedia(file, 'groups');
      if (media?.fileUrl) {
        await preloadImage(media.fileUrl);
        setCoverUrl(media.fileUrl);
        toast.showSuccess((isEn ? 'Image uploaded! Click "Save changes" to apply the cover photo.' : 'Đã tải ảnh lên! Hãy bấm "Lưu thay đổi" để áp dụng ảnh bìa.'));
      } else {
        setCoverUrl(prevCover);
      }
    } catch (err: any) {
      setCoverUrl(prevCover);
      toast.showError(err?.message || (isEn ? 'Could not upload cover photo.' : 'Không thể tải ảnh bìa lên.'));
    } finally {
      setUploadingCover(false);
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.showError((isEn ? 'Group name cannot be empty.' : 'Tên nhóm không được để trống.'));
      return;
    }
    if (uploadingCover) {
      toast.showInfo((isEn ? 'The cover photo is still uploading. Please wait a moment.' : 'Ảnh bìa đang được tải lên, vui lòng đợi trong giây lát.'));
      return;
    }
    try {
      setSaving(true);
      const updated = await groupService.updateGroup(group.id, {
        name: name.trim(),
        description: description.trim(),
        privacy,
        rules: rules.trim(),
        coverUrl: coverUrl.trim() || undefined,
        postApprovalRequired,
      });
      onUpdated(updated);
      toast.showSuccess((isEn ? 'Group info and settings saved!' : 'Đã lưu thông tin và cài đặt nhóm thành công!'));
    } catch (err: any) {
      console.error('Failed to update group:', err);
      toast.showError(err?.response?.data?.message || err?.message || (isEn ? 'Could not save group settings.' : 'Không thể lưu cài đặt nhóm.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = async () => {
    const ok = await confirm({
      title: 'Giải tán nhóm',
      message: `Bạn có chắc muốn xóa nhóm "${group.name}"? Thao tác này sẽ giải tán nhóm và không thể hoàn tác.`,
      confirmText: 'Giải tán nhóm',
      cancelText: 'Hủy bỏ',
      type: 'danger',
    });
    if (!ok) return;
    try {
      await groupService.deleteGroup(group.id);
      toast.showSuccess((isEn ? 'Group disbanded.' : 'Đã giải tán nhóm thành công.'));
      onDeleted();
    } catch (err: any) {
      toast.showError(err?.response?.data?.message || err?.message || (isEn ? 'Could not delete the group.' : 'Không thể xóa nhóm.'));
    }
  };

  return {
    name,
    setName,
    description,
    setDescription,
    privacy,
    setPrivacy,
    rules,
    setRules,
    coverUrl,
    setCoverUrl,
    postApprovalRequired,
    setPostApprovalRequired,
    saving,
    uploadingCover,
    coverInputRef,
    canEditSettings,
    handleCoverUpload,
    handleSave,
    handleDeleteGroup,
  };
};
