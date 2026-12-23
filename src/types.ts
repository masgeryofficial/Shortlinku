export type UserRole = 'publisher' | 'advertiser' | 'both' | 'admin' | 'super_admin';
export type UserStatus = 'active' | 'pending' | 'suspended' | 'banned';
export type AccountLifecycleStatus = 'active' | 'deactivated' | 'deletion_pending' | 'deleted';
export type SuspendDays = 7 | 14 | 30;
export type BanType = 'temporary' | 'permanent' | '';
export type DeletionStatus = 'none' | 'pending_deletion' | 'deleted';
export type IdentityVerificationStatus = 'unverified' | 'pending' | 'approved' | 'rejected';
export type CurrencyCode = 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD';

export type AdminSubRole =
  | 'super_admin'
  | 'finance_admin'
  | 'publisher_manager'
  | 'advertiser_manager'
  | 'campaign_reviewer'
  | 'support_admin'
  | 'technical_admin'
  | 'analyst';

export interface AdminRoleDefinition {
  role: AdminSubRole;
  label: string;
  description: string;
  permissions: string[];
  updatedAt: string;
}

export interface NotificationPreferences {
  email: boolean;
  inApp: boolean;
  security: boolean;
  payout: boolean;
  marketing: boolean;
}

export interface IdentityVerification {
  id: string;
  userId: string;
  username: string;
  email?: string;
  nik: string;
  fullName: string;
  birthDate: string;
  address: string;
  ktpImageUrl: string;
  selfieImageUrl: string;
  ktpImageData?: string;
  selfieImageData?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedByType: 'system' | 'admin';
  reviewedById: string;
  reviewNote?: string;
  systemScore?: number;
  systemDetectedSummary?: string;
  faceMatched?: boolean;
  storageEncrypted?: boolean;
  retentionDays?: number;
  retentionExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserBadgeRecord {
  id: string;
  action: 'assigned' | 'updated' | 'revoked';
  badgeType: string;
  badgeLabel: string;
  badgeColor?: string;
  note?: string;
  actorId: string;
  createdAt: string;
}

export interface UserSanctionRecord {
  id: string;
  action: 'suspend_7' | 'suspend_14' | 'suspend_30' | 'ban_temporary' | 'ban_permanent' | 'reactivate';
  label: string;
  violationCategory?: string;
  reason: string;
  adminNotes?: string;
  evidence?: string;
  suspendDays?: number;
  startAt?: string;
  endAt?: string;
  actorId: string;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  username: string;
  fullName: string;
  avatarUrl?: string;
  role: UserRole;
  adminSubRole?: AdminSubRole;
  activeWorkspace?: 'publisher' | 'advertiser';
  status: UserStatus;
  suspendDays?: number;
  suspendedAt?: string;
  suspendedUntil?: string;
  suspendedUntilMs?: number;
  banType?: BanType;
  bannedAt?: string;
  bannedUntil?: string;
  bannedUntilMs?: number;
  sanctionType?: string;
  violationCategory?: string;
  moderationReason?: string;
  adminNotes?: string;
  sanctionEvidence?: string;
  moderationSource?: 'admin' | 'auto_system';
  violationCount?: number;
  sanctionsHistory?: UserSanctionRecord[];
  deletionStatus?: DeletionStatus;
  accountStatus?: AccountLifecycleStatus;
  deletionRequestedAt?: string;
  deletionScheduledAt?: string;
  scheduledDeletionAt?: string;
  scheduledDeletionMs?: number;
  deactivatedAt?: string;
  reactivatedAt?: string;
  deletionCancelledAt?: string;
  deletedAt?: string;
  deletionReason?: string;
  referralCode: string;
  referredBy?: string;
  availableBalance: number;
  escrowBalance?: number;
  pendingBalance: number;
  totalPaid: number;
  totalEarnings: number;
  advertiserBalance: number;
  promoCreditBalance?: number;
  lowBalanceThreshold?: number;
  lowBalanceAlertEnabled?: boolean;
  customCpmOverride?: number;
  sessionEpoch?: number;
  email?: string;
  phone?: string;
  country?: string;
  language?: string;
  timezone?: string;
  preferredDateFormat?: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
  preferredTimeFormat?: '24h' | '12h';
  taxId?: string;
  taxCountry?: string;
  autoPayoutEnabled?: boolean;
  autoPayoutMethod?: string;
  autoPayoutAccountName?: string;
  autoPayoutAccountNumber?: string;
  notificationPrefs?: NotificationPreferences;
  premiumPlanId?: string;
  premiumPlanName?: string;
  premiumExpiresAt?: string;
  preferredCurrency?: CurrencyCode;
  emailVerified?: boolean;
  smtpEmailVerified?: boolean;
  emailVerifiedAt?: string;
  profileCompleted?: boolean;
  profileCompletedAt?: string;
  authProvider?: string;
  identityVerified?: boolean;
  identityVerificationStatus?: IdentityVerificationStatus;
  identityVerifiedAt?: string;
  identityVerificationId?: string;
  identityReviewedByType?: 'system' | 'admin' | '';
  identityRejectionReason?: string;
  badgeType?: 'verified_publisher' | 'trusted_partner' | 'top_publisher' | 'official_admin' | 'custom' | '';
  badgeLabel?: string;
  badgeColor?: 'blue' | 'emerald' | 'amber' | 'violet' | 'slate';
  badgeAssignedAt?: string;
  badgeHistory?: UserBadgeRecord[];
  createdAt: string;
  updatedAt: string;
}

export type AccountSanctionType = 'suspend_temporary' | 'ban_temporary' | 'ban_permanent';
export type AccountSanctionStatus = 'active' | 'expired' | 'revoked' | 'appealed_approved';
export type AccountAppealStatus = 'pending' | 'under_review' | 'approved' | 'rejected' | 'closed';

export interface AccountSanctionRecord {
  id: string;
  userId: string;
  sanctionType: AccountSanctionType;
  sanctionStatus: AccountSanctionStatus;
  durationDays: number;
  reason: string;
  violationCategory?: string;
  evidence?: string;
  issuedBy: string;
  issuedSource: 'admin' | 'auto_system';
  startedAt: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppealEvidenceFile {
  url: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AccountAppealHistoryItem {
  id: string;
  appealId: string;
  action: string;
  fromStatus?: string;
  toStatus?: string;
  note?: string;
  actorId: string;
  actorRole: string;
  createdAt: string;
}

export interface AccountAppealRecord {
  id: string;
  ticketNumber: string;
  userId: string;
  sanctionId: string;
  publisherName?: string;
  publisherEmail?: string;
  sanctionType?: AccountSanctionType;
  sanctionDurationDays?: number;
  sanctionReason?: string;
  sanctionStartedAt?: string;
  sanctionExpiresAt?: string;
  sanctionIssuedSource?: string;
  subject: string;
  appealReason: string;
  evidenceUrls: AppealEvidenceFile[];
  appealStatus: AccountAppealStatus;
  needsMoreInfo?: boolean;
  infoRequestMessage?: string;
  publisherReply?: string;
  publisherReplyAt?: string;
  adminNotes?: string;
  reviewedBy?: string;
  submittedAt: string;
  reviewedAt?: string;
  updatedAt: string;
  history?: AccountAppealHistoryItem[];
}

export interface UserPrivate {
  uid: string;
  email: string;
  phone?: string;
  country?: string;
  language?: string;
  timezone?: string;
  preferredDateFormat?: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
  preferredTimeFormat?: '24h' | '12h';
  twoFactorEnabled?: boolean;
  emailNotifications?: boolean;
  privacyPublicProfile?: boolean;
  emailVerified?: boolean;
  updatedAt: string;
}

export interface LoginHistoryEntry {
  id: string;
  uid: string;
  email?: string;
  method: string;
  device: string;
  browser: string;
  os: string;
  ipMasked: string;
  country: string;
  status: 'success' | 'blocked' | 'revoked';
  createdAt: string;
}

export type RedirectMode = 'direct' | 'monetized' | 'smart';
export type LinkStatus = 'active' | 'inactive' | 'blocked';

export interface ShortLink {
  id: string;
  userId: string;
  originalUrl: string;
  slug: string;
  title?: string;
  redirectMode: RedirectMode;
  countryRules?: string; // JSON string mapping countryCode -> URL
  deviceRules?: string; // JSON string mapping mobile|desktop -> URL
  hasPassword?: boolean;
  expiresAt?: string;
  status: LinkStatus;
  totalClicks: number;
  validClicks: number;
  uniqueVisitors: number;
  earnings: number;
  securityStatus: 'safe' | 'flagged';
  createdAt: string;
  updatedAt: string;
}

export interface DirectLink {
  id: string;
  userId: string;
  websiteId?: string;
  websiteName: string;
  websiteUrl?: string;
  trackingId?: string;
  destinationUrl: string;
  code: string;
  mode: 'direct' | 'monetized';
  campaignName?: string;
  status: 'active' | 'inactive';
  expiresAt?: string;
  totalClicks: number;
  validClicks: number;
  earnings: number;
  createdAt: string;
  updatedAt: string;
}

export interface LinkClick {
  id: string;
  linkId: string;
  linkType: 'short' | 'direct' | 'ad_unit';
  ownerId: string;
  ipHash?: string;
  country: string;
  device: string;
  browser?: string;
  os?: string;
  referrer?: string;
  isValid: boolean;
  isBot: boolean;
  fraudReason?: string;
  cpmRate?: number;
  earnedAmount: number;
  credited: boolean;
  createdAt: string;
}

export interface Website {
  id: string;
  userId: string;
  name: string;
  domain: string;
  url: string;
  category?: string;
  verificationMethod: 'meta' | 'dns' | 'js' | 'api' | 'html_file';
  verificationToken?: string;
  verificationStatus: 'pending' | 'verified' | 'rejected' | 'suspended';
  rejectionReason?: string;
  eligibilityStatus?: 'pending' | 'approved' | 'rejected' | 'needs_improvement' | 'manual_review';
  eligibilityReasons?: string[];
  eligibilityCheckedAt?: string;
  eligibilityPolicyVersion?: string;
  eligibilityHardBlocked?: boolean;
  trackingEnabled: boolean;
  webhookUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export type PublisherAdFormat =
  | 'display_banner'
  | 'responsive_banner'
  | 'in_article'
  | 'in_feed'
  | 'native'
  | 'sticky'
  | 'anchor'
  | 'multiplex'
  | 'interstitial'
  | 'popup'
  | 'video'
  | 'mobile';

export type PublisherAdSize =
  | '300x250'
  | '336x280'
  | '728x90'
  | '970x90'
  | '970x250'
  | '320x50'
  | '320x100'
  | '300x600'
  | 'responsive';

export interface PublisherAdUnit {
  id: string;
  userId: string;
  websiteId: string;
  websiteName: string;
  websiteDomain: string;
  name: string;
  format: PublisherAdFormat;
  size: PublisherAdSize;
  category?: string;
  status: 'active' | 'paused';
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  websiteStatus?: 'pending' | 'verified' | 'rejected' | 'suspended';
  embedToken?: string;
  codeVersion?: number;
  impressions: number;
  validImpressions: number;
  invalidImpressions?: number;
  requestsCount?: number;
  servedCount?: number;
  renderedCount?: number;
  viewableImpressions?: number;
  pageviewsCount?: number;
  clicks: number;
  validClicks?: number;
  invalidClicks?: number;
  videoStarts?: number;
  videoCompletions?: number;
  videoSkips?: number;
  interstitialCloses?: number;
  nativeEngagements?: number;
  fillRatePct: number;
  earningsUsd: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdSenseIntegration {
  id: string;
  userId: string;
  websiteId: string;
  websiteUrl?: string;
  publisherId: string;
  clientId?: string;
  adSlotId?: string;
  adUnitName: string;
  adPlacement: 'header' | 'footer' | 'sidebar' | 'in_content' | 'responsive' | 'display' | 'auto';
  adCode?: string;
  autoAds?: boolean;
  adsTxtContent?: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export type AdType =
  | 'banner'
  | 'image'
  | 'native'
  | 'text'
  | 'display'
  | 'popup'
  | 'interstitial'
  | 'video'
  | 'sponsored_link'
  | 'in_article'
  | 'in_feed'
  | 'responsive';

export type DirectLinkAdFormatKey =
  | 'display_banner'
  | 'responsive'
  | 'interstitial'
  | 'native'
  | 'in_article'
  | 'in_feed'
  | 'popup';

export interface DirectLinkAdSlotRule {
  slotId: string;
  format: DirectLinkAdFormatKey;
  label: string;
  positionLabel: string;
  enabled: boolean;
  priority: number;
  rotationMode: 'fair' | 'ecpm' | 'weighted';
  maxImpressionsPerSession: number;
  cooldownSeconds: number;
  minParagraphs?: number;
  feedInterval?: number;
  allowFallbackFormat?: boolean;
}

export interface DirectLinkAdSlotsConfig {
  enabled: boolean;
  rotationStrategy: 'fair' | 'ecpm' | 'weighted';
  allowFallbackFormat: boolean;
  preventInterstitialPopupOverlap: boolean;
  globalSessionCap: number;
  interstitialTriggerDelaySeconds: number;
  popupTriggerDelaySeconds: number;
  timerSeconds: number;
  slots: Record<string, DirectLinkAdSlotRule>;
  formats: Record<
    DirectLinkAdFormatKey,
    {
      enabled: boolean;
      label: string;
      description: string;
      maxPerSession: number;
      cooldownSeconds: number;
      priority: number;
      minParagraphs?: number;
      feedInterval?: number;
    }
  >;
  updatedAt?: string;
}

export type BannerSize =
  | '728x90'
  | '970x90'
  | '468x60'
  | '300x250'
  | '336x280'
  | '300x600'
  | '160x600'
  | '320x100'
  | '320x50'
  | '970x250'
  | 'responsive';

export type BiddingStrategy = 'manual_cpc' | 'auto_optimize_conversions';
export type GeoTargetingMode = 'all' | 'include' | 'exclude';
export type CampaignObjective = 'traffic' | 'awareness' | 'conversions' | 'leads';
export type PricingModel = 'cpm' | 'cpc' | 'vcpm' | 'cpa' | 'fixed';

export interface AdCampaign {
  id: string;
  advertiserId: string;
  name: string;
  campaignObjective?: CampaignObjective;
  adType: AdType;
  bannerSize?: BannerSize;
  title: string;
  description?: string;
  callToAction?: string;
  destinationUrl: string;
  imageUrl?: string;
  videoUrl?: string;
  pricingModel: PricingModel;
  biddingStrategy?: BiddingStrategy;
  bidRate: number;
  maxBidCap?: number;
  bidAdjustmentPct?: number;
  dailyBudget: number;
  totalBudget: number;
  spentBudget: number;
  impressions: number;
  validClicks: number;
  invalidImpressions?: number;
  invalidClicks?: number;
  videoStarts?: number;
  quartile25Count?: number;
  quartile50Count?: number;
  quartile75Count?: number;
  videoCompletions?: number;
  videoSkips?: number;
  videoDurationSumSec?: number;
  videoOrientation?: 'auto' | 'portrait' | 'landscape';
  videoWidth?: number;
  videoHeight?: number;
  videoDurationSec?: number;
  allowCloseButton?: boolean;
  interstitialCloses?: number;
  nativeEngagements?: number;
  skipAfterSeconds?: number;
  closeAfterSeconds?: number;
  displayDurationSeconds?: number;
  conversions?: number;
  startDate?: string;
  endDate?: string;
  cpcLastUpdatedAt?: string;
  geoTargetingMode?: GeoTargetingMode;
  geoTargetCountries?: string[];
  targetRegions?: string[];
  targetLanguages?: string[];
  targetDevices?: ('desktop' | 'mobile' | 'tablet')[];
  targetOS?: string[];
  targetBrowsers?: string[];
  targetCategories?: string[];
  audienceSegments?: string[];
  adSchedule?: string;
  priorityWeight?: number;
  qualityScore?: number;
  rejectionReason?: string;
  status: 'pending_review' | 'active' | 'paused' | 'rejected' | 'completed';
  advertiserName?: string;
  advertiserUsername?: string;
  advertiserCountry?: string;
  advertiserVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AdReportStatus =
  | 'open'
  | 'reviewed'
  | 'warned_advertiser'
  | 'ad_disabled'
  | 'dismissed';

export interface AdReport {
  id: string;
  campaignId: string;
  campaignTitle?: string;
  advertiserId?: string;
  advertiserName?: string;
  advertiserCountry?: string;
  advertiserVerified?: boolean;
  publisherId?: string;
  unitId?: string;
  adType?: string;
  reporterUserId: string;
  reporterType?: 'logged_in' | 'guest';
  reason: string;
  details?: string;
  sourcePath?: string;
  adStatus?: string;
  status: AdReportStatus;
  adminNote?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface BlockedAdItem {
  id: string;
  userId: string;
  campaignId: string;
  advertiserId?: string;
  reason?: string;
  sourcePath?: string;
  createdAt: string;
}

export interface PublicAdvertiserProfile {
  advertiserId: string;
  displayName: string;
  username: string;
  country: string;
  identityVerified: boolean;
  updatedAt: string;
}

export interface AdPublicDisclosure {
  campaignId: string;
  campaignName?: string;
  title: string;
  description?: string;
  callToAction?: string;
  imageUrl?: string;
  destinationUrl?: string;
  adType?: string;
  adStatus?: string;
  advertiserId: string;
  advertiserName: string;
  advertiserUsername?: string;
  advertiserCountry: string;
  advertiserVerified: boolean;
  targeting: {
    geoTargetingMode?: string;
    geoTargetCountries: string[];
    targetCategories: string[];
    targetDevices: string[];
    targetOS: string[];
    targetBrowsers: string[];
    targetLanguages: string[];
    audienceSegments: string[];
    pricingModel?: string;
  };
  reasonsSummary: string[];
}

export interface AdConversionEvent {
  id: string;
  pixelId: string;
  uid: string;
  campaignId?: string;
  campaignName?: string;
  eventName: string;
  conversionValueUsd: number;
  pageUrl?: string;
  source: 'script' | 'img_pixel' | 'test';
  createdAt: string;
}

export interface AdvertiserConversionTrackingSummary {
  pixelId: string;
  defaultEventName: string;
  totalConversions: number;
  totalValueUsd: number;
  campaigns: Array<{
    campaignId: string;
    campaignName: string;
    validClicks: number;
    conversions: number;
    conversionRatePct: number;
    conversionValueUsd: number;
  }>;
  recentEvents: AdConversionEvent[];
}

export interface Withdrawal {
  id: string;
  userId: string;
  amount: number; // USD
  amountIdr: number;
  method: string;
  accountName: string;
  accountNumber: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected' | 'refunded';
  receiptUrl?: string;
  adminNote?: string;
  balanceReturned?: boolean;
  processedBy?: string;
  kycVerificationId?: string;
  createdAt: string;
  updatedAt: string;
}

export type TopupMethod = 'midtrans' | 'xendit' | 'bank_transfer' | 'paypal';
export type TopupStatus = 'pending' | 'awaiting_verification' | 'paid' | 'rejected';

export interface AdvertiserTopup {
  id: string;
  userId: string;
  amountIdr: number;
  amountUsd: number;
  method: TopupMethod;
  channel: string;
  paymentCode?: string;
  referenceCode?: string;
  adminNote?: string;
  status: TopupStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  roleContext: 'publisher' | 'advertiser' | 'platform';
  type:
    | 'publisher_earning'
    | 'ad_spend'
    | 'deposit'
    | 'payout'
    | 'promo_credit'
    | 'refund'
    | 'premium_purchase'
    | 'invalid_deduction'
    | 'referral_commission';
  amountUsd: number;
  platformFeeUsd: number;
  balanceAfterUsd: number;
  referenceId?: string;
  description: string;
  status: 'completed' | 'held' | 'pending' | 'reversed';
  createdAt: string;
}

export interface FraudAlert {
  id: string;
  targetUserId: string;
  targetUsername?: string;
  monetizationSource?: 'shortlink' | 'website';
  linkId?: string;
  linkType?: 'short' | 'direct';
  linkCode?: string;
  revenueValidationId?: string;
  websiteId?: string;
  websiteDomain?: string;
  adUnitId?: string;
  campaignId?: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  reason: string;
  qualityScore: number;
  penaltyWeight?: number;
  remainingPenaltyWeight?: number;
  scoreRestored?: boolean;
  heldAmountUsd: number;
  originalHeldAmountUsd?: number;
  refundedAmountUsd?: number;
  remainingHeldUsd?: number;
  ipMasked?: string;
  country?: string;
  status: 'open' | 'investigating' | 'resolved' | 'appealed' | 'partially_approved' | 'approved' | 'rejected';
  activeAppealId?: string;
  activeAppealStatus?: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface TrafficAppealStatusEvent {
  status: 'pending' | 'approved' | 'rejected';
  label: string;
  note?: string;
  actor?: string;
  at: string;
}

export interface TrafficAppeal {
  id: string;
  userId: string;
  username?: string;
  fullName?: string;
  fraudAlertId?: string;
  monetizationSource?: 'shortlink' | 'website';
  revenueValidationId?: string;
  linkId?: string;
  linkType?: 'short' | 'direct';
  websiteDomain?: string;
  violationType?: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  eventCreatedAt?: string;
  heldAmountUsd?: number;
  penaltyWeight?: number;
  message: string;
  evidenceUrl?: string;
  evidenceNote?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  scoreBefore?: number;
  scoreAfter?: number;
  scoreDelta?: number;
  shortlinkScoreBefore?: number;
  shortlinkScoreAfter?: number;
  websiteScoreBefore?: number;
  websiteScoreAfter?: number;
  refundedUsd?: number;
  remainingHeldUsd?: number;
  refundTxId?: string;
  refundedAt?: string;
  statusHistory?: TrafficAppealStatusEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface AppealRefundRecord {
  id: string;
  appealId: string;
  fraudAlertId?: string;
  monetizationSource?: 'shortlink' | 'website';
  amountUsd: number;
  heldAmountUsd: number;
  remainingHeldUsd: number;
  status: 'completed';
  description: string;
  refundedAt: string;
}

export interface PremiumPlan {
  id: string;
  targetRole: 'publisher' | 'advertiser';
  name: string;
  description: string;
  priceUsd: number;
  durationDays: number;
  features: string[];
  revenueShareBoostPct?: number;
  adPriorityBoostPct?: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PremiumSubscription {
  id: string;
  userId: string;
  planId: string;
  planName: string;
  targetRole: 'publisher' | 'advertiser';
  priceUsd: number;
  status: 'active' | 'expired' | 'cancelled';
  startedAt: string;
  expiresAt: string;
}

export interface WebhookDeliveryLog {
  id: string;
  userId: string;
  event: string;
  targetUrl: string;
  statusCode: number;
  success: boolean;
  responseTimeMs: number;
  payloadPreview: string;
  createdAt: string;
}

export interface SupportAttachment {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes?: number;
  size?: number;
}

export interface LiveChatMessage {
  id: string;
  ticketId: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'admin';
  message: string;
  attachments?: SupportAttachment[];
  isInternalNote?: boolean;
  createdAt: string;
}

export type LiveChatSessionStatus = 'waiting' | 'active' | 'closed';

export interface LiveChatSession {
  id: string;
  sessionCode: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: 'publisher' | 'advertiser' | 'both' | 'guest' | 'user';
  status: LiveChatSessionStatus;
  assignedAdminId?: string;
  assignedAdminName?: string;
  userPresence?: 'online' | 'offline' | 'away';
  adminPresence?: 'online' | 'offline' | 'away';
  unreadForAdmin: number;
  unreadForUser: number;
  lastMessage?: string;
  lastSenderRole?: 'user' | 'admin' | 'system';
  lastMessageAt?: string;
  startedAt: string;
  endedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LiveChatChatMessage {
  id: string;
  sessionId: string;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'admin' | 'system';
  message: string;
  attachments?: SupportAttachment[];
  readByAdmin?: boolean;
  readByUser?: boolean;
  createdAt: string;
}

export interface ApiKey {
  id: string;
  userId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  secretHash: string;
  rateLimitPerMin: number;
  requestsCount: number;
  status: 'active' | 'revoked';
  createdAt: string;
}

export type NotificationRoleContext = 'publisher' | 'advertiser' | 'both' | 'admin';

export type NotificationTargetGroup = 'all' | 'kyc_verified' | 'premium' | 'specific_uids';

export interface NotificationItem {
  id: string;
  userId: string;
  type: 'announcement' | 'maintenance' | 'payment' | 'withdrawal' | 'campaign' | 'warning' | 'system';
  title: string;
  message: string;
  isRead: boolean;
  readAt?: string;
  createdAt: string;
  updatedAt?: string;
  roleContext?: NotificationRoleContext;
  category?: string;
  targetTab?: string;
  relatedId?: string;
  targetGroup?: NotificationTargetGroup;
  targetUids?: string[];
  eventId?: string;
  eventTitle?: string;
  status?: 'active' | 'draft' | 'archived';
  readCount?: number;
  unreadCount?: number;
  totalTargetCount?: number;
}

export type SupportTicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_user'
  | 'answered'
  | 'resolved'
  | 'closed';

export interface SupportTicket {
  id: string;
  ticketCode?: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  userRole?: 'publisher' | 'advertiser' | 'both' | 'user';
  subject: string;
  category?: string;
  priority?: 'low' | 'medium' | 'normal' | 'high' | 'urgent';
  assignedTo?: string;
  assignedAdminName?: string;
  internalNotes?: string;
  csatRating?: number;
  message: string;
  attachments?: SupportAttachment[];
  status: SupportTicketStatus;
  adminReply?: string;
  lastChatMessage?: string;
  lastChatRole?: 'user' | 'admin';
  lastChatAt?: string;
  messageCount?: number;
  hasUnreadUserReply?: boolean;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolvedByName?: string | null;
  closedAt?: string | null;
  closedBy?: string | null;
  closedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CountryCpmRate {
  countryCode: string;
  countryName: string;
  cpmRate: number;
  cpcRate: number;
  mobileMultiplier: number;
  desktopMultiplier: number;
  updatedAt: string;
}

export type ThemePresetId =
  | 'classic_cobalt'
  | 'midnight_obsidian'
  | 'emerald_fintech'
  | 'editorial_warm'
  | 'shortlinku-default'
  | 'midnight-pro'
  | 'emerald-business'
  | 'purple-galaxy'
  | 'sunset-creative'
  | 'black-gold-premium';

export type ThemeRadiusScale = 'sharp' | 'rounded' | 'soft' | 'pill';
export type ThemeShadowScale = 'none' | 'subtle' | 'elevated' | 'glow';
export type ThemeSidebarStyle = 'solid' | 'translucent' | 'bordered' | 'dark-accent';
export type ThemeNavbarStyle = 'solid' | 'glass' | 'minimal' | 'gradient';
export type ThemeLayoutStyle =
  | 'minimal'
  | 'dark-pro'
  | 'corporate'
  | 'galaxy-glass'
  | 'creative-bold'
  | 'luxury-exec';

export type WebsiteThemeCategory =
  | 'Minimalist'
  | 'Dark Mode'
  | 'Corporate'
  | 'Futuristic'
  | 'Creative'
  | 'Luxury'
  | 'Custom';

export interface ThemeDesignTokens {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  surfaceMutedColor: string;
  textColor: string;
  textMutedColor: string;
  borderColor: string;
  sidebarBg: string;
  sidebarText: string;
  navbarBg: string;
  navbarText: string;
  heroBg: string;
  footerBg: string;
  footerText: string;
  fontFamily: string;
  displayFontFamily: string;
  radiusScale: ThemeRadiusScale;
  shadowScale: ThemeShadowScale;
  sidebarStyle: ThemeSidebarStyle;
  navbarStyle: ThemeNavbarStyle;
  layoutStyle: ThemeLayoutStyle;
  colorMode: 'light' | 'dark';
}

export interface WebsiteTheme {
  id: string;
  name: string;
  description: string;
  category: WebsiteThemeCategory;
  thumbnailUrl: string;
  enabled: boolean;
  isBuiltIn: boolean;
  isDefault: boolean;
  tokens: ThemeDesignTokens;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalWebsiteThemeState {
  activeThemeId: string;
  defaultThemeId: string;
  customOverrides?: Partial<ThemeDesignTokens> | null;
  themes: WebsiteTheme[];
  updatedBy?: string;
  updatedAt: string;
}

export type ArticleCategory = 'Berita' | 'Sport' | 'Aneka Masak' | 'Aneka Belanja';

export interface Article {
  id: string;
  title: string;
  slug: string;
  category: ArticleCategory;
  excerpt: string;
  content: string;
  imageUrl: string;
  authorName: string;
  readMinutes?: number;
  status: 'published' | 'draft';
  createdAt: string;
  updatedAt: string;
}

export type HelpArticleCategory =
  | 'Tutorial'
  | 'Pelatihan'
  | 'Panduan Publisher'
  | 'Panduan Advertiser'
  | 'Panduan Keamanan & Pembayaran';

export interface HelpArticle {
  id: string;
  title: string;
  slug: string;
  category: HelpArticleCategory;
  targetAudience?: 'Semua' | 'Pengunjung' | 'Publisher' | 'Advertiser';
  excerpt: string;
  content: string;
  imageUrl: string;
  authorName: string;
  readMinutes?: number;
  status: 'published' | 'draft';
  createdAt: string;
  updatedAt: string;
}

export interface BankTransferAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  enabled: boolean;
  logoUrl?: string;
  instructions?: string;
  updatedAt?: string;
}

export type TestimonialVerificationStatus = 'ai_sample' | 'pending_verification' | 'verified_real';
export type TestimonialSyncStatus = 'synced' | 'pending_firebase' | 'pending_neon' | 'sync_error';
export type TestimonialAvatarSource = 'ai_generated_asset' | 'uploaded_vault' | 'external_url';

export interface PublicTestimonial {
  id: string;
  slotIndex?: number;
  name: string;
  role: string;
  media?: string;
  company?: string;
  quote: string;
  avatarUrl?: string;
  avatarSource?: TestimonialAvatarSource;
  rating: number;
  enabled?: boolean;
  verificationStatus?: TestimonialVerificationStatus;
  publicationApproved?: boolean;
  isSampleIllustration?: boolean;
  version?: number;
  syncStatus?: TestimonialSyncStatus;
  lastSyncedNeonAt?: string;
  lastSyncedFirebaseAt?: string;
  syncError?: string;
  updatedAt?: string;
}

export interface TestimonialSyncHealth {
  neonConnected: boolean;
  neonError?: string;
  slotCount: number;
  syncedSlots: number;
  pendingOutboxCount: number;
  failedOutboxCount: number;
  slots: PublicTestimonial[];
  legacyTableName?: string | null;
  firebaseConfigured?: boolean;
  serverFirebaseAdminReady?: boolean;
  checkedAt?: string;
}

export interface PlatformSettings {
  id: string;
  siteName: string;
  siteUrl: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords?: string;
  seoAuthor?: string;
  seoRobots?: 'index, follow' | 'noindex, follow' | 'index, nofollow' | 'noindex, nofollow';
  canonicalUrl?: string;
  seoAutoCanonical?: boolean;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string;
  twitterCardType?: 'summary_large_image' | 'summary';
  twitterHandle?: string;
  twitterImageUrl?: string;
  seoSchemaEnabled?: boolean;
  minWithdrawalIdr: number;
  minDepositUsd?: number;
  platformFeePct?: number;
  usdToIdrRate: number;
  usdToEurRate?: number;
  usdToGbpRate?: number;
  usdToSgdRate?: number;
  payoutScheduleDays: string;
  referralCommissionPct: number;
  publisherRevenueSharePct: number;
  minCpmFloorUsd?: number;
  minCpcFloorUsd?: number;
  frequencyCapPerHour?: number;
  allowedWebsiteCategories?: string;
  advertiserBalanceWithdrawEnabled?: boolean;
  directModeEnabled: boolean;
  monetizedModeEnabled: boolean;
  popupAdsEnabled: boolean;
  interstitialAdsEnabled?: boolean;
  popupTriggerDelaySeconds?: number;
  interstitialTriggerDelaySeconds?: number;
  popupFreqCapPerSession?: number;
  adsenseGlobalEnabled: boolean;
  adSourcePriority?: 'shortlinku_first' | 'google_first' | 'shortlinku_only' | 'google_only';
  googleAdSensePublisherId?: string;
  googleAdSenseDefaultSlotId?: string;
  googleAdSenseVerified?: boolean;
  bankTransferEnabled?: boolean;
  advertiserBankAccounts?: BankTransferAccount[];
  testimonials?: PublicTestimonial[];
  maintenanceMode: boolean;
  maintenanceMessage?: string;
  maintenanceDurationMinutes?: number;
  maintenanceStartedAt?: string;
  maintenanceEndsAt?: string;
  themePreset?: ThemePresetId;
  themeFrontHtml?: string;
  themeFooterHtml?: string;
  faviconUrl?: string;
  blockedDomains: string;
  contactEmail: string;
  autoModerationEnabled?: boolean;
  autoSuspendEnabled?: boolean;
  autoSuspendDays?: 7 | 14 | 30;
  autoSuspendViolationThreshold?: number;
  autoBanEnabled?: boolean;
  autoBanMode?: BanType;
  autoBanViolationThreshold?: number;
  autoKycApprovalEnabled?: boolean;
  skipAdAfterSeconds?: number;
  interstitialCloseAfterSeconds?: number;
  nativeDisplaySeconds?: number;
  maxAdsPerVisitorHour?: number;
  adCooldownSeconds?: number;
  maxFullscreenPerSession?: number;
  videoFreqCapPerSession?: number;
  interstitialFreqCapPerSession?: number;
  nativeFreqCapPerSession?: number;
  allowedAdFormats?: string[];
  fallbackAdEnabled?: boolean;
  fallbackAdTitle?: string;
  fallbackAdDescription?: string;
  fallbackAdImageUrl?: string;
  fallbackAdUrl?: string;
  requireRegistrationApproval?: boolean;
  requireEmailSmtpVerification?: boolean;
  registrationSmtpNotifyEnabled?: boolean;
  authGoogleLoginEnabled?: boolean;
  authGoogleRegisterEnabled?: boolean;
  authEmailLoginEnabled?: boolean;
  authEmailRegisterEnabled?: boolean;
  midtransEnabled?: boolean;
  xenditEnabled?: boolean;
  paypalEnabled?: boolean;
  // Category 1: Website, Global SEO & Redirect Extensions
  googleSiteVerification?: string;
  bingSiteVerification?: string;
  ga4MeasurementId?: string;
  gtmContainerId?: string;
  customMetaTags?: Array<{ id?: string; attrType: 'name' | 'property'; key: string; content: string }>;
  sitemapExcludedPaths?: string;
  sitemapIncludedPaths?: string;
  robotsCustomRules?: string;
  canonicalForceHttps?: boolean;
  canonicalWwwPolicy?: 'keep' | 'force_www' | 'strip_www';
  canonicalTrailingSlash?: 'keep' | 'always' | 'never';
  headerScriptsHtml?: string;
  footerScriptsHtml?: string;
  custom404Title?: string;
  custom404Description?: string;
  // Category 2: Authentication & Security Extensions
  allowedRegistrationRoles?: Array<'publisher' | 'advertiser' | 'both'>;
  googleOAuthEnabled?: boolean;
  googleOAuthClientIdPreview?: string;
  passwordMinLength?: number;
  passwordRequireUppercase?: boolean;
  passwordRequireNumber?: boolean;
  passwordRequireSymbol?: boolean;
  sessionLifetimeHours?: number;
  maxConcurrentSessions?: number;
  loginMaxAttempts?: number;
  loginLockoutMinutes?: number;
  csrfProtectionEnabled?: boolean;
  apiRateLimitPerMin?: number;
  cookieSecureMode?: 'auto' | 'strict' | 'lax';
  // Category 2b: User Registration Field Validation Policy
  regFullNameValidationEnabled?: boolean;
  regFullNameMinLength?: number;
  regFullNameMaxLength?: number;
  regUsernameValidationEnabled?: boolean;
  regUsernameMinLength?: number;
  regUsernameMaxLength?: number;
  regEmailValidationEnabled?: boolean;
  regPhoneRequired?: boolean;
  regPhoneValidationEnabled?: boolean;
  regErrFullNameTooShort?: string;
  regErrFullNameTooLong?: string;
  regErrUsernameTaken?: string;
  regErrUsernameInvalid?: string;
  regErrEmailInvalid?: string;
  regErrPhoneInvalid?: string;
  // Category 3: Email & SMTP Extensions
  emailProviderType?: 'auto_relay' | 'custom_smtp' | 'api_fallback';
  emailFallbackEnabled?: boolean;
  emailVerificationTtlHours?: number;
  emailResendCooldownSeconds?: number;
  // Category 5: Bank Transfer & Advertiser Top-Up Extensions
  minTopupIdr?: number;
  maxTopupIdr?: number;
  topupPaymentDeadlineHours?: number;
  topupAdminFeePct?: number;
  topupTransferInstructions?: string;
  // Category 6: Global Advertising Script & Targeting Extensions
  adsScriptEnabled?: boolean;
  adsScriptVersion?: string;
  adsScriptCacheSeconds?: number;
  adsGeoTargetingDefault?: string;
  adsDeviceTargetingDefault?: 'all' | 'desktop' | 'mobile';
  // Category 7: Homepage Testimonials Carousel Extensions
  testimonialAutoplayEnabled?: boolean;
  testimonialAutoplayIntervalMs?: number;
  testimonialAnimationMs?: number;
  testimonialSwipeEnabled?: boolean;
  testimonialShowArrows?: boolean;
  testimonialCardsDesktop?: 1 | 2 | 3;
  // Category 8: User Moderation Extensions
  autoModerationAllowAppeals?: boolean;
  permanentBanRequireExplicitConfirm?: boolean;
  // Category 9: Visual Customization & Brand Assets
  logoLightUrl?: string;
  logoDarkUrl?: string;
  heroBannerDesktopUrl?: string;
  heroBannerMobileUrl?: string;
  heroCtaText?: string;
  heroCtaUrl?: string;
  brandAccentColor?: string;
  // Category 10: General & System Localization Defaults
  defaultLanguage?: 'id' | 'en';
  timezone?: string;
  dateFormat?: 'dd/MM/yyyy' | 'yyyy-MM-dd' | 'dd MMM yyyy';
  numberFormat?: 'id-ID' | 'en-US';
  defaultCurrency?: 'IDR' | 'USD' | 'EUR' | 'GBP' | 'SGD';
  defaultPaginationSize?: 10 | 20 | 50 | 100;
  defaultNotificationChannels?: Array<'in_app' | 'email'>;
  // Category 11: Identity Verification & KYC Extensions
  kycProvider?: 'gemini_vision' | 'manual_only' | 'external_unconfigured' | 'veriff_external' | 'sumsub_external';
  kycMinOcrConfidence?: number;
  kycRequireTamperingCheck?: boolean;
  kycRequireConsistencyCheck?: boolean;
  kycMinFaceMatchScore?: number;
  kycRequireFaceDetection?: boolean;
  kycRequireLivenessCheck?: boolean;
  kycAllowManualResubmit?: boolean;
  kycRetentionDays?: number;
  updatedAt: string;
}

export interface SeoRedirectRule {
  id: string;
  sourcePath: string;
  targetUrl: string;
  statusCode: 301 | 302 | 307 | 308;
  isActive: boolean;
  preserveQuery: boolean;
  notes?: string;
  hitCount: number;
  lastHitAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSecurityLog {
  id: string;
  userId: string;
  username?: string;
  email?: string;
  role?: string;
  eventType: string;
  method?: string;
  status: string;
  ipMasked?: string;
  deviceInfo?: string;
  details?: string;
  createdAt: string;
}

export interface PaymentWebhookLog {
  id: string;
  provider: string;
  orderId: string;
  transactionId?: string;
  eventType?: string;
  httpStatus: number;
  signatureValid: boolean;
  processStatus: string;
  errorMessage?: string;
  payloadSummary?: Record<string, any>;
  retryCount?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface SystemHealthSnapshot {
  checkedAt: string;
  app: { status: 'healthy' | 'degraded'; uptimeSeconds: number; nodeVersion: string; memoryMb: number };
  database: { status: 'healthy' | 'unconfigured' | 'error'; latencyMs: number; tableCount: number; engine: string };
  smtp: { status: 'healthy' | 'auto_relay' | 'unconfigured' | 'error'; mode: string; detail: string };
  paymentGateways: {
    midtrans: { enabled: boolean; configured: boolean; environment: string };
    xendit: { enabled: boolean; configured: boolean; environment: string };
    paypal: { enabled: boolean; configured: boolean; environment: string };
  };
  ads: {
    scriptEnabled: boolean;
    scriptVersion: string;
    totalRequests24h: number;
    filledRequests24h: number;
    fillRatePct: number;
    failedOrEmpty24h: number;
  };
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: string;
  createdAt: string;
}

export type LowBalanceAlertDeliveryStatus = 'sent' | 'smtp_not_configured' | 'failed';

export type SmtpSecurityMode = 'ssl' | 'tls' | 'none';

export interface SmtpStatusSummary {
  configured: boolean;
  mode: 'custom_hosting' | 'custom_env' | 'auto_ethereal' | 'none';
  host?: string;
  port?: number;
  security?: SmtpSecurityMode;
  from?: string;
  customConfigured?: boolean;
}

export interface AdminSmtpIntegrationConfig {
  mode: 'auto' | 'custom';
  host: string;
  port: number;
  secure: boolean;
  security?: SmtpSecurityMode;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  updatedAt?: string;
}

import type {
  EmailTemplateType,
  EmailTemplateRoleGroup,
  EmailTemplateCategory,
  EmailTemplateDesignConfig,
  EmailTemplateConfig,
} from './lib/emailTemplateMeta';

export type {
  EmailTemplateType,
  EmailTemplateRoleGroup,
  EmailTemplateCategory,
  EmailTemplateDesignConfig,
  EmailTemplateConfig,
};

export interface EmailBrandingConfig {
  id?: string;
  logoUrl: string;
  bannerUrl: string;
  primaryColor: string;
  headerBgColor?: string;
  footerText?: string;
  applyGlobally?: boolean;
  updatedAt?: string;
}

export type AdminEmailTemplatesConfig = Record<EmailTemplateType, EmailTemplateConfig>;

export type EmailLogType =
  | EmailTemplateType
  | 'activation'
  | 'test'
  | 'registration_pending'
  | 'registration_decision'
  | 'low_balance'
  | 'system';

export interface SystemEmailLog {
  id: string;
  templateType?: EmailLogType;
  recipient: string;
  subject: string;
  status: 'success' | 'failed';
  detail: string;
  smtpMode?: 'custom_hosting' | 'custom_env' | 'auto_ethereal' | 'none';
  messageId?: string;
  previewUrl?: string;
  timestamp: string;
}

export interface AdminPaymentGatewaysConfig {
  midtrans: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    merchantId: string;
    clientKey: string;
    serverKey: string;
    hasServerKey?: boolean;
    credentialSource?: 'env' | 'db' | 'none';
    envConfigured?: boolean;
    isPlaceholder?: boolean;
  };
  xendit: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    publicKey: string;
    secretKey: string;
    webhookToken: string;
    hasSecretKey?: boolean;
    hasWebhookToken?: boolean;
    credentialSource?: 'env' | 'db' | 'none';
    envConfigured?: boolean;
    isPlaceholder?: boolean;
  };
  paypal: {
    enabled: boolean;
    environment: 'sandbox' | 'live';
    clientId: string;
    clientSecret: string;
    webhookId?: string;
    businessEmail: string;
    hasClientSecret?: boolean;
    hasWebhookId?: boolean;
    credentialSource?: 'env' | 'db' | 'none';
    envConfigured?: boolean;
    isPlaceholder?: boolean;
  };
  updatedAt?: string;
}

export interface PublicPaymentMethodsStatus {
  midtrans: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    configuredLive: boolean;
  };
  xendit: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    configuredLive: boolean;
  };
  paypal: {
    enabled: boolean;
    environment: 'sandbox' | 'live';
    configuredLive: boolean;
    businessEmail?: string;
  };
  smtp?: SmtpStatusSummary;
}

export interface LowBalanceEmailLog {
  id: string;
  balanceUsd: number;
  thresholdUsd: number;
  recipientEmail: string;
  status: LowBalanceAlertDeliveryStatus;
  detail: string;
  triggeredAt: string;
  isTest?: boolean;
  previewUrl?: string;
  messageId?: string;
  subject?: string;
  htmlBody?: string;
  smtpMode?: 'custom_hosting' | 'custom_env' | 'auto_ethereal';
}

export interface AdvertiserLowBalanceAlertConfig {
  uid: string;
  enabled: boolean;
  thresholdUsd: number;
  recipientEmail: string;
  cooldownHours: number;
  lastKnownBalanceUsd: number;
  alertTriggeredWhileBelow: boolean;
  alertReadWhileBelow?: boolean;
  lastAlertReadAt?: string;
  lastAlertSentAt?: string;
  lastAlertBalanceUsd?: number;
  lastDeliveryStatus?: LowBalanceAlertDeliveryStatus;
  lastDeliveryDetail?: string;
  history: LowBalanceEmailLog[];
  updatedAt: string;
}

export type AdvertiserActivityType =
  | 'campaign_status'
  | 'topup'
  | 'balance_deduction'
  | 'threshold';

export interface AdvertiserActivityLog {
  id: string;
  uid: string;
  type: AdvertiserActivityType;
  title: string;
  description: string;
  status?: string;
  amountUsd?: number;
  balanceAfterUsd?: number;
  relatedId?: string;
  actor?: 'user' | 'admin' | 'system';
  createdAt: string;
}

export type EventType = 'rank_prize' | 'cpm_booster' | 'general';
export type EventTargetType = 'all' | 'kyc_verified' | 'premium' | 'specific_uids';
export type EventAdminStatus = 'draft' | 'published' | 'active' | 'inactive' | 'ended';
export type EventEffectiveStatus = 'upcoming' | 'ongoing' | 'ended';

export interface EventRankPrize {
  rank: string;
  prize: string;
  minRequirement?: string;
}

export interface PublisherEvent {
  id: string;
  title: string;
  description: string;
  bannerUrl?: string;
  eventType: EventType;
  rewardSummary: string;
  cpmBoosterValue?: string;
  cpmBoosterRules?: string;
  rankPrizes?: EventRankPrize[];
  startAt: string;
  endAt: string;
  status: EventAdminStatus;
  effectiveStatus: EventEffectiveStatus;
  targetType: EventTargetType;
  targetUids?: string[];
  terms?: string;
  additionalInfo?: string;
  notificationSent?: boolean;
  notificationId?: string;
  notificationSentAt?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RevenueValidationItem {
  id: string;
  sourceType: 'ad_impression' | 'ad_click' | 'shortlink_click' | 'direct_link_click' | string;
  adUnitId?: string;
  campaignId?: string;
  linkId?: string;
  publisherId?: string;
  publisherUsername?: string;
  campaignName?: string;
  grossAdvertiserUsd: number;
  publisherAmountUsd: number;
  platformFeeUsd: number;
  riskScore: number;
  status: 'validated' | 'pending_validation' | 'under_review' | 'rejected' | 'reversed' | string;
  reason?: string;
  reconciliationId?: string;
  createdAt: string;
  releasedAt?: string;
  reversedAt?: string;
}

export interface PublisherMonetizationSummary {
  financials: {
    estimatedToday: number;
    estimatedYesterday: number;
    estimatedThisMonth: number;
    finalizedEarningsUsd: number;
    pendingValidationUsd: number;
    invalidTrafficAdjustmentsUsd: number;
    availableBalanceUsd: number;
    pendingWithdrawalUsd: number;
    paidEarningsUsd: number;
    adUnitEarningsUsd: number;
    linkEarningsUsd: number;
    pendingValidationCount: number;
    rejectedValidationCount: number;
  };
  funnel: {
    pageviews: number;
    pageviewsToday: number;
    adRequests: number;
    adServed: number;
    adRendered: number;
    viewableImpressions: number;
    billableImpressions: number;
    totalImpressions: number;
    invalidImpressions: number;
    validAdClicks: number;
    invalidAdClicks: number;
    validLinkClicks: number;
    invalidLinkClicks: number;
    totalClicks: number;
    ctrPct: number;
    eCPM: number;
    overallEcpm: number;
    pageRPM: number;
    impressionRPM: number;
  };
  videoMetrics: {
    starts: number;
    quartile25: number;
    quartile50: number;
    quartile75: number;
    completes: number;
    skips: number;
    closes: number;
  };
  unitPerformance: Array<{
    id: string;
    name: string;
    format: string;
    size: string;
    websiteDomain: string;
    status: string;
    requestsCount: number;
    servedCount: number;
    renderedCount: number;
    viewableImpressions: number;
    validImpressions: number;
    invalidImpressions: number;
    validClicks: number;
    invalidClicks: number;
    ctrPct: number;
    eCPM: number;
    pageRPM: number;
    earningsUsd: number;
  }>;
  dailySeries: Array<{
    date: string;
    adImpressions: number;
    invalidImpressions: number;
    linkClicks: number;
    invalidLinkClicks: number;
    pageviews: number;
    adEarningsUsd: number;
    linkEarningsUsd: number;
    finalizedEarningsUsd: number;
    escrowEarningsUsd: number;
    totalEarningsUsd: number;
    rpmUsd: number;
    eCpmUsd: number;
  }>;
  revenueValidations: RevenueValidationItem[];
}

export interface RevenueReconciliationReport {
  parity: {
    totalAdvertiserSpendUsd: number;
    totalPublisherNetUsd: number;
    totalPlatformFeeUsd: number;
    reconciliationDiffUsd: number;
    status: 'matched' | 'discrepancy_detected' | string;
    escrowHeldUsd: number;
    invalidDeductedUsd: number;
    validatedCount: number;
    pendingCount: number;
    rejectedCount: number;
    legacyUnlinkedImpressions: number;
    postgresErrors24h: number;
  };
  batches: Array<{
    id: string;
    batch_date: string;
    status: string;
    validated_count: number;
    released_count: number;
    rejected_count: number;
    gross_advertiser_usd: number;
    publisher_net_usd: number;
    platform_fee_usd: number;
    reconciliation_diff_usd: number;
    notes?: string;
    created_at: string;
  }>;
  pendingEscrowItems: RevenueValidationItem[];
}


