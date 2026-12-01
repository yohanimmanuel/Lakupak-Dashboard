'use client';

import React, { useState, useEffect, useRef, useMemo, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { User, Mail, Phone, MapPin, Upload, X, ChevronDown, AtSign, Lock, Eye, EyeOff, Key } from 'lucide-react';
import { SalesAgent } from './TeamList';
import { uploadToCloudinaryDirect } from '@/utils/cloudinaryDirect';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';

interface BasicProfileInfoProps {
  formData: Partial<SalesAgent>;
  onFormChange: (updates: Partial<SalesAgent>) => void;
  onTabCompletion: (tabId: 'profile', isComplete: boolean) => void;
  mode: 'create' | 'edit';
}

const roleOptions: NonNullable<SalesAgent['role']>[] = [
  'Sales Manager',
  'Sales Rep',
  'Sales Support',
  'Lead Gen',
  'Account Manager',
];

const statusOptions: NonNullable<SalesAgent['status']>[] = ['active', 'inactive'];

const GENDER_OPTIONS = [
  { value: 'Male', key: 'male' },
  { value: 'Female', key: 'female' },
  { value: 'Other', key: 'other' },
  { value: 'Prefer not to say', key: 'preferNotToSay' },
] as const;

function passwordRules(password: string) {
  return {
    length: password.length >= 8 && password.length <= 128,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    digit: /\d/.test(password),
    special: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password),
    trimmed: password === password.trim(),
  };
}

export default function BasicProfileInfo({
  formData,
  onFormChange,
  onTabCompletion,
  mode,
}: BasicProfileInfoProps) {
  const { tBasicProfile, translateAgentRole, translateAgentStatus } = useSalesTranslations();
  const [avatarPreview, setAvatarPreview] = useState<string | null>(formData.avatar || null);
  const [isUploading, setIsUploading] = useState(false);
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [showSexDropdown, setShowSexDropdown] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changePasswordError, setChangePasswordError] = useState<string | null>(null);
  const roleDropdownRef = useRef<HTMLDivElement>(null);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const sexDropdownRef = useRef<HTMLDivElement>(null);
  const prevIsCompleteRef = useRef<boolean | undefined>(undefined);

  const isEdit = mode === 'edit';
  const hasExistingPassword = Boolean(formData.hasPassword);
  const passwordValue = formData.password || '';
  const rules = passwordRules(passwordValue);
  const isValidPassword = Object.values(rules).every(Boolean);
  const passwordStrength = useMemo(() => {
    const { length, uppercase, lowercase, digit, special } = rules;
    return [length, uppercase, lowercase, digit, special].filter(Boolean).length;
  }, [rules]);

  const isComplete = useMemo(() => {
    const hasName = Boolean(formData.name?.trim());
    const hasUsername = Boolean(formData.username?.trim());
    if (!hasName || !hasUsername) return false;
    if (isEdit) {
      if (passwordValue) return isValidPassword;
      return hasExistingPassword || Boolean(passwordValue && isValidPassword);
    }
    return Boolean(passwordValue) && isValidPassword;
  }, [
    formData.name,
    formData.username,
    passwordValue,
    isValidPassword,
    isEdit,
    hasExistingPassword,
  ]);

  useLayoutEffect(() => {
    if (prevIsCompleteRef.current !== isComplete) {
      prevIsCompleteRef.current = isComplete;
      onTabCompletion('profile', isComplete);
    }
  }, [isComplete, onTabCompletion]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (roleDropdownRef.current && !roleDropdownRef.current.contains(event.target as Node)) {
        setShowRoleDropdown(false);
      }
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(event.target as Node)) {
        setShowStatusDropdown(false);
      }
      if (sexDropdownRef.current && !sexDropdownRef.current.contains(event.target as Node)) {
        setShowSexDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleAvatarUpload = async (file: File) => {
    if (!file) return;

    setIsUploading(true);
    try {
      const result = await uploadToCloudinaryDirect(file, 'sales-agents/avatars');
      if (result.success && result.url) {
        setAvatarPreview(result.url);
        onFormChange({ avatar: result.url });
      } else {
        throw new Error(result.error || 'Upload failed');
      }
    } catch (error) {
      alert(tBasicProfile('uploadFailed', { error: error instanceof Error ? error.message : tBasicProfile('unknownError') }));
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveAvatar = () => {
    setAvatarPreview(null);
    onFormChange({ avatar: undefined });
  };

  const applyPasswordChange = () => {
    setChangePasswordError(null);
    const nextRules = passwordRules(newPassword);
    if (!Object.values(nextRules).every(Boolean)) {
      setChangePasswordError(tBasicProfile('passwordRequirements'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setChangePasswordError(tBasicProfile('passwordsDoNotMatch'));
      return;
    }
    onFormChange({ password: newPassword });
    setShowChangePasswordModal(false);
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">{tBasicProfile('title')}</h3>
      </div>

      <div className="flex flex-col items-center">
        <div className="relative mb-4">
          <div className="w-24 h-24 bg-gray-200 rounded-full flex items-center justify-center overflow-hidden border-4 border-white shadow-md">
            {avatarPreview ? (
              <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              <span className="text-2xl font-medium text-gray-600">
                {formData.name?.split(' ').map(n => n[0]).join('').toUpperCase() || 'SA'}
              </span>
            )}
          </div>
          {avatarPreview && (
            <button
              onClick={handleRemoveAvatar}
              className="absolute -top-1 -right-1 w-6 h-6 bg-red-500 rounded-full flex items-center justify-center border-2 border-white hover:bg-red-600 transition-colors"
            >
              <X className="w-3 h-3 text-white" />
            </button>
          )}
        </div>
        <label className="cursor-pointer">
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleAvatarUpload(file);
            }}
            className="hidden"
            disabled={isUploading}
          />
          <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors text-sm font-medium text-gray-700">
            <Upload className="w-4 h-4" />
            {isUploading ? tBasicProfile('uploading') : avatarPreview ? tBasicProfile('changeAvatar') : tBasicProfile('uploadAvatar')}
          </div>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('fullName')} <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <User className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={formData.name || ''}
              onChange={(e) => onFormChange({ name: e.target.value })}
              placeholder={tBasicProfile('fullNamePlaceholder')}
              className="w-full pl-10 pr-4 py-2 text-black text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('email')}
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="email"
              value={formData.email || ''}
              onChange={(e) => onFormChange({ email: e.target.value })}
              placeholder={tBasicProfile('emailPlaceholder')}
              className="w-full pl-10 pr-4 py-2 text-black text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('phone')}
          </label>
          <div className="relative">
            <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="tel"
              value={formData.phone || ''}
              onChange={(e) => onFormChange({ phone: e.target.value })}
              placeholder={tBasicProfile('phonePlaceholder')}
              className="w-full pl-10 pr-4 py-2 text-black text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('role')}
          </label>
          <div className="relative" ref={roleDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setShowRoleDropdown(!showRoleDropdown);
                setShowStatusDropdown(false);
              }}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent text-black text-left flex items-center justify-between"
            >
              <span className={formData.role ? 'text-black' : 'text-gray-500'}>
                {formData.role ? translateAgentRole(formData.role) : tBasicProfile('selectRole')}
              </span>
              <ChevronDown className="w-4 h-4 text-gray-400" />
            </button>
            {showRoleDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-white border border-[#e6e6e6] rounded-lg shadow-lg max-h-40 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => {
                    onFormChange({ role: null });
                    setShowRoleDropdown(false);
                  }}
                  className="w-full px-3 py-2 text-xs text-left hover:bg-gray-100 text-gray-500"
                >
                  {tBasicProfile('selectRole')}
                </button>
                {roleOptions.map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => {
                      onFormChange({ role });
                      setShowRoleDropdown(false);
                    }}
                    className={`w-full px-3 py-2 text-xs text-left hover:bg-gray-100 ${
                      formData.role === role ? 'text-[#0a61d7] font-semibold bg-gray-50' : 'text-gray-700'
                    }`}
                  >
                    {translateAgentRole(role)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('status')}
          </label>
          <div className="relative" ref={statusDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setShowStatusDropdown(!showStatusDropdown);
                setShowRoleDropdown(false);
              }}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent text-black text-left flex items-center justify-between"
            >
              <span className={formData.status ? 'text-black' : 'text-gray-500'}>
                {formData.status ? translateAgentStatus(formData.status) : tBasicProfile('selectStatus')}
              </span>
              <ChevronDown className="w-4 h-4 text-gray-400" />
            </button>
            {showStatusDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-white border border-[#e6e6e6] rounded-lg shadow-lg max-h-40 overflow-y-auto">
                {statusOptions.map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => {
                      onFormChange({ status });
                      setShowStatusDropdown(false);
                    }}
                    className={`w-full px-3 py-2 text-xs text-left hover:bg-gray-100 ${
                      formData.status === status ? 'text-[#0a61d7] font-semibold bg-gray-50' : 'text-gray-700'
                    }`}
                  >
                    {translateAgentStatus(status)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('territory')}
          </label>
          <div className="relative">
            <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={formData.territory || ''}
              onChange={(e) => onFormChange({ territory: e.target.value })}
              placeholder={tBasicProfile('territoryPlaceholder')}
              className="w-full pl-10 pr-4 py-2 text-black text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-2">
            {tBasicProfile('sex')}
          </label>
          <div className="relative" ref={sexDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setShowSexDropdown(!showSexDropdown);
                setShowRoleDropdown(false);
                setShowStatusDropdown(false);
              }}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent text-black text-left flex items-center justify-between"
            >
              <span className={formData.sex ? 'text-black' : 'text-gray-500'}>
                {formData.sex
                  ? tBasicProfile(`genderOptions.${GENDER_OPTIONS.find(g => g.value === formData.sex)?.key ?? 'other'}`)
                  : tBasicProfile('selectGender')}
              </span>
              <ChevronDown className="w-4 h-4 text-gray-400" />
            </button>
            {showSexDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-white border border-[#e6e6e6] rounded-lg shadow-lg max-h-40 overflow-y-auto">
                {GENDER_OPTIONS.map(({ value, key }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      onFormChange({ sex: value });
                      setShowSexDropdown(false);
                    }}
                    className={`w-full px-3 py-2 text-xs text-left hover:bg-gray-100 ${
                      formData.sex === value ? 'text-[#0a61d7] font-semibold bg-gray-50' : 'text-gray-700'
                    }`}
                  >
                    {tBasicProfile(`genderOptions.${key}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
          {tBasicProfile('appCredentials')}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-2">
              {tBasicProfile('username')} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <AtSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={formData.username || ''}
                onChange={(e) => onFormChange({ username: e.target.value })}
                placeholder={tBasicProfile('usernamePlaceholder')}
                autoComplete="off"
                className="w-full pl-10 pr-4 py-2 text-black text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent"
                required
              />
            </div>
          </div>

          {!isEdit || !hasExistingPassword ? (
            <div>
              <div className="flex items-center justify-between gap-3 mb-2">
                <label className="text-xs font-medium text-gray-700">
                  {tBasicProfile('password')} <span className="text-red-500">*</span>
                  <span className="text-[10px] text-gray-500 ml-1">
                    {tBasicProfile('passwordHint')}
                  </span>
                </label>
                <div className="flex items-center gap-0.5 shrink-0 ml-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`h-1.5 w-5 rounded-sm transition-colors ${
                        i <= passwordStrength
                          ? passwordStrength <= 1
                            ? 'bg-red-500'
                            : passwordStrength <= 2
                              ? 'bg-amber-500'
                              : passwordStrength <= 3
                                ? 'bg-yellow-500'
                                : 'bg-emerald-500'
                          : 'bg-gray-200'
                      }`}
                    />
                  ))}
                </div>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordValue}
                  onChange={(e) => onFormChange({ password: e.target.value })}
                  placeholder={tBasicProfile('passwordPlaceholder')}
                  autoComplete="new-password"
                  className={`w-full pl-10 pr-10 py-2 text-black text-xs border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent ${
                    passwordValue
                      ? isValidPassword
                        ? 'border-emerald-400'
                        : 'border-amber-400'
                      : 'border-gray-300'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-gray-700">{tBasicProfile('password')}</label>
                <button
                  type="button"
                  onClick={() => {
                    setChangePasswordError(null);
                    setShowChangePasswordModal(true);
                  }}
                  className="flex items-center gap-1 text-xs font-semibold text-[#0a61d7] hover:text-[#084ba6] transition-colors"
                >
                  <Key className="w-3 h-3" />
                  {tBasicProfile('changePassword')}
                </button>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="password"
                  value="••••••••"
                  disabled
                  className="w-full pl-10 pr-4 py-2 text-gray-400 text-xs border border-gray-200 rounded-lg bg-gray-50 cursor-not-allowed"
                />
              </div>
              {passwordValue && (
                <p className="mt-1 text-[10px] text-emerald-600">✓ {tBasicProfile('passwordSet')}</p>
              )}
            </div>
          )}
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-700 mb-2">
          {tBasicProfile('bio')}
        </label>
        <textarea
          value={formData.bio || ''}
          onChange={(e) => onFormChange({ bio: e.target.value })}
          placeholder={tBasicProfile('bioPlaceholder')}
          rows={4}
          className="w-full text-black text-xs border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent resize-none"
        />
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
        <p className="text-xs text-blue-800">
          <strong>{tBasicProfile('note')}</strong> {tBasicProfile('requiredNote')}
        </p>
      </div>

      {showChangePasswordModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50">
            <div
              className="bg-white rounded-xl shadow-xl w-full max-w-md mx-4 p-4"
              role="dialog"
              aria-modal="true"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2">
                  <Key className="w-5 h-5 text-gray-500" />
                  {tBasicProfile('changePassword')}
                </h3>
                <button
                  onClick={() => setShowChangePasswordModal(false)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-2">
                    {tBasicProfile('newPassword')}
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-black border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7]"
                    autoComplete="new-password"
                  />
                  <p className="mt-1 text-[10px] text-gray-500">{tBasicProfile('passwordHint')}</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-2">
                    {tBasicProfile('confirmPassword')}
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-black border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7]"
                    autoComplete="new-password"
                  />
                </div>
                {changePasswordError ? (
                  <p className="text-xs text-red-600">{changePasswordError}</p>
                ) : null}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowChangePasswordModal(false)}
                    className="px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg"
                  >
                    {tBasicProfile('cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={applyPasswordChange}
                    className="px-3 py-2 text-xs font-semibold text-white bg-[#0a61d7] hover:bg-[#084ba6] rounded-lg"
                  >
                    {tBasicProfile('savePassword')}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
