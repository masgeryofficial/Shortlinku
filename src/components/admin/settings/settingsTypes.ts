import React from 'react';
import {
  AdCampaign,
  AdminPaymentGatewaysConfig,
  AdminSmtpIntegrationConfig,
  AdvertiserTopup,
  AuditLog,
  BankTransferAccount,
  EmailBrandingConfig,
  IdentityVerification,
  PlatformSettings,
  PublicTestimonial,
  SmtpStatusSummary,
  UserProfile,
} from '../../../types';

export type SettingsCategoryId =
  | 'cat01_seo_redirects'
  | 'cat02_auth_security'
  | 'cat03_email_smtp'
  | 'cat04_payment_gateway'
  | 'cat05_bank_topup'
  | 'cat06_advertising'
  | 'cat07_homepage_testimonials'
  | 'cat08_moderation_control'
  | 'cat09_visual_branding'
  | 'cat10_general_system'
  | 'cat11_kyc_management';

export type SettingsStatusLevel = 'configured' | 'partial' | 'not_configured' | 'attention';

export interface SettingsCategoryMeta {
  id: SettingsCategoryId;
  shortTitle: string;
  fullTitle: string;
  description: string;
  keywords: string[];
  subTabs: Array<{ id: string; label: string }>;
}

export interface SharedSettingsProps {
  formSettings: PlatformSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<PlatformSettings>>;
  persistSettings: (
    next: PlatformSettings,
    auditAction?: string,
    details?: string
  ) => Promise<boolean>;
  getAdminAuthHeaders: () => Promise<Record<string, string>>;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onRunServerAction?: (action: string, payload: Record<string, any>) => Promise<boolean>;
  isSuperAdmin: boolean;
  adminToken?: string;
}

export interface Cat01Props extends SharedSettingsProps {
  savingSeo: boolean;
  onSaveSeoOnly: () => Promise<void>;
  compressSeoImageFile: (file: File) => Promise<string>;
}

export interface Cat02Props extends SharedSettingsProps {
  savingAuthSettings: boolean;
  authConfirmModalOpen: boolean;
  setAuthConfirmModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  authSaveFeedback: { type: 'success' | 'error'; text: string } | null;
  setAuthSaveFeedback: React.Dispatch<
    React.SetStateAction<{ type: 'success' | 'error'; text: string } | null>
  >;
  onRequestSaveAuthSettings: () => void;
  onExecuteSaveAuthSettings: () => Promise<void>;
}

export interface Cat03Props extends SharedSettingsProps {
  smtpConfig: AdminSmtpIntegrationConfig;
  setSmtpConfig: React.Dispatch<React.SetStateAction<AdminSmtpIntegrationConfig>>;
  smtpStatus: SmtpStatusSummary | null;
  setSmtpStatus: React.Dispatch<React.SetStateAction<SmtpStatusSummary | null>>;
  smtpHasSavedPass: boolean;
  setSmtpHasSavedPass: React.Dispatch<React.SetStateAction<boolean>>;
  smtpTestEmail: string;
  setSmtpTestEmail: React.Dispatch<React.SetStateAction<string>>;
  smtpTestResult: {
    ok: boolean;
    detail: string;
    previewUrl?: string;
    smtpMode?: string;
  } | null;
  setSmtpTestResult: React.Dispatch<
    React.SetStateAction<{
      ok: boolean;
      detail: string;
      previewUrl?: string;
      smtpMode?: string;
    } | null>
  >;
  testingSmtp: boolean;
  setTestingSmtp: React.Dispatch<React.SetStateAction<boolean>>;
  verifyingSmtp: boolean;
  setVerifyingSmtp: React.Dispatch<React.SetStateAction<boolean>>;
  savingSmtpReg: boolean;
  setSavingSmtpReg: React.Dispatch<React.SetStateAction<boolean>>;
  showSmtpPass: boolean;
  setShowSmtpPass: React.Dispatch<React.SetStateAction<boolean>>;
  loadEmailLogs: (
    statusOverride?: 'all' | 'success' | 'failed',
    searchOverride?: string
  ) => Promise<void>;
  renderEmailTemplatesSection: () => React.ReactNode;
  renderEmailLogsSection: () => React.ReactNode;
}

export interface IntegrationsEncryptionStatus {
  configured: boolean;
  validFormat: boolean;
  format: 'hex64' | 'base64_32b' | 'invalid' | 'missing';
  keyBits: number;
  cipher: string;
  activeDatabaseEnvVar?: string;
  error: string | null;
}

export interface Cat04Props extends SharedSettingsProps {
  paymentGateways: AdminPaymentGatewaysConfig;
  setPaymentGateways: React.Dispatch<React.SetStateAction<AdminPaymentGatewaysConfig>>;
  savingGateways: boolean;
  setSavingGateways: React.Dispatch<React.SetStateAction<boolean>>;
  showGatewaySecrets: { midtrans: boolean; xendit: boolean; paypal: boolean };
  setShowGatewaySecrets: React.Dispatch<
    React.SetStateAction<{ midtrans: boolean; xendit: boolean; paypal: boolean }>
  >;
  gatewaysLoaded: boolean;
  gatewaysLoadError: string | null;
  reloadGatewaysConfig: () => Promise<void>;
  encryptionStatus?: IntegrationsEncryptionStatus | null;
}

export interface Cat05Props extends SharedSettingsProps {
  currentBankAccounts: BankTransferAccount[];
  newBankName: string;
  setNewBankName: React.Dispatch<React.SetStateAction<string>>;
  newBankAccountNumber: string;
  setNewBankAccountNumber: React.Dispatch<React.SetStateAction<string>>;
  newBankAccountHolder: string;
  setNewBankAccountHolder: React.Dispatch<React.SetStateAction<string>>;
  editingBankId: string | null;
  setEditingBankId: React.Dispatch<React.SetStateAction<string | null>>;
  editBankName: string;
  setEditBankName: React.Dispatch<React.SetStateAction<string>>;
  editBankAccountNumber: string;
  setEditBankAccountNumber: React.Dispatch<React.SetStateAction<string>>;
  editBankAccountHolder: string;
  setEditBankAccountHolder: React.Dispatch<React.SetStateAction<string>>;
  savingBankAccounts: boolean;
  onSaveBankAccountsOnly: (
    nextAccounts: BankTransferAccount[],
    nextEnabled?: boolean,
    successMsg?: string
  ) => Promise<boolean>;
  onAddBankAccount: () => Promise<void>;
  topups: AdvertiserTopup[];
}

export interface Cat06Props extends SharedSettingsProps {
  campaigns: AdCampaign[];
  onNavigateTab?: (tab: string) => void;
}

export interface Cat07Props extends SharedSettingsProps {
  getTestimonialSlots: (raw?: PublicTestimonial[]) => PublicTestimonial[];
  compressTestimonialAvatarFile: (file: File) => Promise<string>;
  savingTestimonials: boolean;
  setSavingTestimonials: React.Dispatch<React.SetStateAction<boolean>>;
}

export interface Cat08Props extends SharedSettingsProps {
  renderAutoModerationCard: (standaloneSave?: boolean) => React.ReactNode;
  auditLogs: AuditLog[];
  onNavigateTab?: (tab: string) => void;
}

export interface Cat09Props extends SharedSettingsProps {
  emailBranding: EmailBrandingConfig;
  setEmailBranding: React.Dispatch<React.SetStateAction<EmailBrandingConfig>>;
  onNavigateTab?: (tab: string) => void;
}

export interface Cat10Props extends SharedSettingsProps {
  onExportBackup: () => void;
  auditLogs: AuditLog[];
  usersCount: number;
}

export interface Cat11Props extends SharedSettingsProps {
  identityVerifications: IdentityVerification[];
  users: UserProfile[];
  onNavigateTab?: (tab: string) => void;
}

export const STATUS_BADGE_MAP: Record<
  SettingsStatusLevel,
  { label: string; className: string }
> = {
  configured: {
    label: 'Configured',
    className:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  partial: {
    label: 'Partial',
    className:
      'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  not_configured: {
    label: 'Not Configured',
    className:
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
  attention: {
    label: 'Attention',
    className:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
};

export function isMaskedOrPlaceholderSecret(val?: string, isPlaceholderFlag?: boolean): boolean {
  if (isPlaceholderFlag) return true;
  const s = String(val || '').trim().toLowerCase();
  if (!s) return true;
  if (s.includes('shortlinkudemo') || s.includes('shortlinku_demo') || s.includes('shortlinku-paypal-sandbox')) {
    return true;
  }
  return false;
}
