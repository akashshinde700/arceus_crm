// Shared type definitions for Arceus CRM
export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string; // ADMIN | MANAGER | CALLER | REP
  color: string;
  phone?: string | null;
  active: boolean;
  createdAt: string;
}

export interface Contact {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  position?: string | null;
  source: string; // MANUAL | GOOGLE_MAPS | INDIA_MART | TRADE_FAIR | REFERRAL | WEBSITE | WHATSAPP | CAMPAIGN | IMPORT
  status: string; // NEW | CONTACTED | QUALIFIED | CUSTOMER | LOST
  tags: string;
  city?: string | null;
  address?: string | null;
  website?: string | null;
  rating: number;
  score: number;
  machineInterest?: string | null; // machine/product the enquiry is about
  notes?: string | null;
  doNotContact: boolean; // true => never auto-email/WhatsApp this lead
  notInterestedAt?: string | null; // marked Not Interested at
  cooldownNotified: boolean;
  clientId?: string | null; // set when this lead is a prospect hunted FOR a client
  category?: string | null; // lead type (lib/lead-category); LOST leads show as Lost
  categoryAt?: string | null;
  groupNo?: number | null; // campaign group of 400 among all leads (lib/lead-groups)
  ownerGroupNo?: number | null; // campaign group among the owner's own leads
  assignedToId?: string | null;
  assignedTo?: TeamMember | null;
  createdAt: string;
  updatedAt: string;
}

export interface Campaign {
  id: string;
  name: string;
  channel: string; // EMAIL | WHATSAPP
  status: string; // RUNNING | PAUSED | COMPLETED | CANCELLED
  subject?: string | null;
  body: string;
  mediaUrl?: string | null;
  attachments?: string | null; // email only - JSON array [{url, filename}]
  system: boolean;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  replies: number;
  createdAt: string;
  completedAt?: string | null;
  messages?: CampaignMessage[];
  groupNo?: number | null; // lead group of 400 it went to
  groupScope?: string | null; // ALL | member id | UNASSIGNED
  audienceLabel?: string | null; // e.g. "Group 5 · All leads · Follow up"
  createdById?: string | null;
  createdBy?: { id: string; name: string; color?: string | null } | null;
  waInstance?: string | null; // the starter's own WhatsApp number (instance)
  waitingFor?: { id: string; name: string } | null; // queued behind this campaign on the same number
}

export interface CampaignMessage {
  id: string;
  campaignId: string;
  contactId?: string | null;
  contact?: { id: string; name: string; company?: string | null } | null;
  to: string;
  toName?: string | null;
  status: string; // PENDING | SENT | FAILED | SKIPPED
  error?: string | null;
  sentAt?: string | null;
  createdAt: string;
}

export interface Notification {
  id: string;
  type: string; // FOLLOW_UP_OVERDUE | FOLLOW_UP_ESCALATED | COOLDOWN_READY | LEAD_FORWARDED | IMPORT | SYSTEM
  title: string;
  body?: string | null;
  read: boolean;
  createdAt: string;
}

export interface Deal {
  id: string;
  title: string;
  value: number;
  currency: string;
  stage: string; // NEW_ENQUIRY | REQUIREMENT | QUOTATION | NEGOTIATION | PO_ADVANCE | MANUFACTURING | DISPATCH_INSTALL | WON | LOST
  probability: number;
  contactId?: string | null;
  contact?: Contact | null;
  machineId?: string | null;
  machine?: Machine | null;
  quantity: number;
  quoteNumber?: string | null;
  assignedToId?: string | null;
  assignedTo?: TeamMember | null;
  expectedCloseDate?: string | null;
  closedAt?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Machine {
  id: string;
  name: string;
  category: string; // PACKING | FILLING | HANDLING | PROCESS | ACCESSORY
  description?: string | null;
  basePrice?: number | null;
  active: boolean;
  createdAt: string;
}

export interface FollowUp {
  id: string;
  title: string;
  description?: string | null;
  type: string; // CALL | EMAIL | WHATSAPP | MEETING | SITE_VISIT | TASK
  dueDate: string;
  status: string; // PENDING | COMPLETED | CANCELLED
  priority: string; // LOW | MEDIUM | HIGH
  contactId?: string | null;
  contact?: Contact | null;
  dealId?: string | null;
  deal?: Deal | null;
  assignedToId?: string | null;
  assignedTo?: TeamMember | null;
  completedAt?: string | null;
  ownerAlertedAt?: string | null; // owner alerted in-app (overdue)
  customerNudgedAt?: string | null; // customer auto-reminded via WA/Email
  createdAt: string;
}

export interface Activity {
  id: string;
  type: string; // NOTE | CALL | EMAIL | WHATSAPP | MEETING | STAGE_CHANGE | STATUS_CHANGE | CREATED
  content: string;
  contactId?: string | null;
  contact?: Contact | null;
  dealId?: string | null;
  deal?: Deal | null;
  userId?: string | null;
  user?: TeamMember | null;
  createdAt: string;
}

export interface EmailLog {
  id: string;
  toEmail: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  body: string;
  attachments?: string | null; // JSON string: [{url, filename, size}]
  status: string; // SENT | FAILED | SIMULATED
  error?: string | null;
  contactId?: string | null;
  contact?: Contact | null;
  dealId?: string | null;
  sentById?: string | null;
  sentBy?: TeamMember | null;
  createdAt: string;
}

export interface WhatsAppLog {
  id: string;
  toPhone: string;
  message: string;
  template?: string | null;
  mediaUrl?: string | null;
  status: string;
  error?: string | null;
  contactId?: string | null;
  contact?: Contact | null;
  dealId?: string | null;
  sentById?: string | null;
  sentBy?: TeamMember | null;
  createdAt: string;
}

export interface MediaAsset {
  id: string;
  filename: string;
  original: string;
  mime: string;
  size: number;
  url: string;
  createdAt: string;
}

export interface AiAgent {
  id: string;
  key: string; // sdr | followup | analyst | support
  name: string;
  role: string;
  color: string;
  emoji: string;
  persona: string;
  enabled: boolean;
  tasksDone: number;
  createdAt: string;
}

export interface AiChatMessage {
  id: string;
  agentKey: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  direction: string; // IN | OUT
  author: string; // contact | agent | system | ai:receptionist
  body: string;
  mediaUrl?: string | null;
  mediaMime?: string | null;
  mediaName?: string | null;
  subject?: string | null;
  status: string; // DELIVERED | SENT | FAILED | SIMULATED
  error?: string | null;
  viaAi: boolean;
  viaRule?: string | null;
  createdAt: string;
}

export interface Conversation {
  id: string;
  contactId?: string | null;
  contact?: Contact | null;
  channel: string; // WHATSAPP | EMAIL
  identifier: string;
  status: string; // OPEN | RESOLVED
  subject?: string | null;
  unread: number;
  lastMessageAt: string;
  lastMessagePreview: string;
  assignedToId?: string | null;
  assignedTo?: TeamMember | null;
  autoReplied: number;
  aiHandled: boolean;
  createdAt: string;
  messages?: ChatMessage[];
}

export interface AutoReplyRule {
  id: string;
  name: string;
  channel: string; // ALL | WHATSAPP | EMAIL
  matchType: string; // CONTAINS_ANY | CONTAINS_ALL | REGEX
  keywords: string;
  replyText: string;
  mediaUrl?: string | null;
  priority: number;
  enabled: boolean;
  aiEnhance: boolean;
  hitCount: number;
  createdAt: string;
}

export interface Settings {
  id: string;
  companyName: string;
  currency: string;
  emailSignature: string;
  waDefaultTemplate: string;
  evolutionApiUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  // Automation engine
  autoOutreachEnabled: boolean;
  autoOutreachEmailSubject: string;
  autoOutreachEmailBody: string;
  autoOutreachWaBody: string;
  autoOutreachMediaUrl: string;
  waDelayMinSec: number;
  waDelayMaxSec: number;
  emailDelayMinSec: number;
  emailDelayMaxSec: number;
  missedFollowUpDays: number;
  followUpNudgeWaBody: string;
  followUpNudgeEmailSubject: string;
  followUpNudgeEmailBody: string;
  notInterestedCooldownDays: number;
  appBaseUrl: string; // public origin used to turn uploaded media into absolute URLs for WhatsApp gateways
  // Full autopilot
  autoEnrichEnabled: boolean;
  autoEnrichPerTick: number;
  autoTouchEnabled: boolean;
  autoTouchDays: number;
  autoTouchWaBody: string;
  autoTouchEmailSubject: string;
  autoTouchEmailBody: string;
  dailyDigestEnabled: boolean;
  lastDigestDate: string;
  aiAgentsAutoRun: boolean;
  // Reply intent autopilot (the pipeline moves itself)
  autoIntentEnabled: boolean;
  autoDealEnabled: boolean;
  // Auto re-approach after the not-interested cool-down
  autoReapproachEnabled: boolean;
  autoReapproachEmailSubject: string;
  autoReapproachEmailBody: string;
  lastMaintenanceDate: string;
  // Quiet send window (autopilot politeness)
  sendWindowEnabled: boolean;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  indiamartApiKey: string;
  metaVerifyToken: string;
  glmApiKey: string;
  glmModel: string;
  geminiApiKey: string;
  nvidiaApiKey: string;
  openrouterApiKey: string;
  openrouterModel: string;
  claudeApiKey: string;
  claudeModel: string;
  // Auto-reply engine
  autoReplyEnabled: boolean;
  autoReplyAiEnabled: boolean;
  autoReplyGreeting: string;
  autoReplyAwayBody: string;
  businessHoursEnabled: boolean;
  businessHoursStart: number;
  businessHoursEnd: number;
  autoReplyCooldownMin: number;
  aiReplyPersona: string;
  notifyOnAutoReply: boolean;
  configuredSecrets?: Record<string, boolean>;
  /** true when the Evolution instance is fully configured (works for admins and members) */
  evolutionConfigured?: boolean;
}

export interface GeneratedLead {
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  city?: string;
  industry?: string;
  interest?: string;
  sourceUrl?: string;
  score: number;
  reason: string;
}

// Lead scraped by the Team Lead Scraper (business type + location hierarchy based)
export interface ScrapedLead {
  name: string;
  company?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  area?: string;
  city?: string;
  district?: string;
  state?: string;
  country?: string;
  pincode?: string;
  businessType?: string;
  leadType?: string;
  businessSize?: string;
  website?: string;
  sourceUrl?: string;
  score: number;
  reason: string;
}

export interface ScrapeJob {
  id: string;
  businessTypes: string;
  country: string;
  state?: string | null;
  district?: string | null;
  city?: string | null;
  area?: string | null;
  pincode?: string | null;
  filters?: string | null;
  status: string; // RUNNING | DONE | FAILED
  totalFound: number;
  importedCount: number;
  provider?: string | null;
  usedSearch: boolean;
  queries?: string | null; // JSON string[]
  results?: string | null; // JSON ScrapedLead[] snapshot
  note?: string | null;
  error?: string | null;
  scrapedById?: string | null;
  scrapedBy?: TeamMember | null;
  createdAt: string;
  completedAt?: string | null;
}

export interface DashboardStats {
  contacts: { total: number; byStatus: Record<string, number> };
  deals: {
    total: number;
    openValue: number;
    wonValue: number;
    weightedValue: number;
    byStage: Record<string, number>;
  };
  followups: { today: number; overdue: number; upcoming: number; dueSoon: FollowUp[] };
  outreach: { emailsThisWeek: number; whatsappThisWeek: number };
  conversionRate: number;
  sourceBreakdown: { source: string; count: number }[];
  recentActivities: Activity[];
  topDeals: Deal[];
  weekSeries: { label: string; leads: number; activities: number }[];
}

// Pipeline stage meta
export const DEAL_STAGES = ["NEW_ENQUIRY", "REQUIREMENT", "QUOTATION", "NEGOTIATION", "PO_ADVANCE", "MANUFACTURING", "DISPATCH_INSTALL", "WON", "LOST"] as const;
export const MACHINE_CATEGORIES = ["PACKING", "FILLING", "HANDLING", "PROCESS", "ACCESSORY"] as const;
export const CONTACT_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "CUSTOMER", "LOST"] as const;
export const LEAD_SOURCES = ["MANUAL", "GOOGLE_MAPS", "INDIA_MART", "TRADE_FAIR", "REFERRAL", "WEBSITE", "WHATSAPP", "CAMPAIGN", "IMPORT", "SCRAPER", "AI_HUNTER"] as const;

/** Friendly labels for lead sources (single source of truth for dropdowns). */
export const SOURCE_LABELS: Record<string, string> = {
  MANUAL: "Manual",
  GOOGLE_MAPS: "Google Maps",
  INDIA_MART: "IndiaMART",
  TRADE_FAIR: "Trade Fair",
  REFERRAL: "Referral",
  WEBSITE: "Website",
  WHATSAPP: "WhatsApp",
  CAMPAIGN: "Campaign",
  IMPORT: "Imported",
  SCRAPER: "Web Scraper",
  AI_HUNTER: "AI Hunter",
};
export const FOLLOWUP_TYPES = ["CALL", "EMAIL", "WHATSAPP", "MEETING", "SITE_VISIT", "TASK"] as const;
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export const TEAM_ROLES = ["ADMIN", "MANAGER", "CALLER", "REP"] as const;

export type ViewId =
  | "dashboard"
  | "leads"
  | "clients"
  | "pipeline"
  | "followups"
  | "inbox"
  | "email"
  | "whatsapp"
  | "campaigns"
  | "aihunter"
  | "aiteam"
  | "team"
  | "settings";

// Lead-gen agency mode: a client whose product we hunt customers for
export interface ClientProfile {
  id: string;
  name: string;
  website: string;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  about?: string | null;
  businessModel?: string | null;
  targetAudience?: string | null;
  icpBusinessTypes: string;
  icpLocations: string;
  pitchAngle?: string | null;
  senderName?: string | null;
  emailSubject?: string | null;
  emailBody?: string | null;
  waBody?: string | null;
  mediaUrl?: string | null;
  scrapeStatus: string; // PENDING | RUNNING | READY | FAILED
  scrapeNote?: string | null;
  lastHuntAt?: string | null;
  active: boolean;
  // autopilot
  autoHuntEnabled: boolean;
  huntIntervalHours: number;
  maxProspectsPerHunt: number;
  minScore: number;
  autoOutreachEnabled: boolean;
  outreachChannel: string; // EMAIL | WHATSAPP | BOTH
  maxOutreachPerDay: number;
  outreachSentToday: number;
  outreachDayStamp?: string | null;
  nextHuntAt?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { contacts: number; hunts: number };
  hunts?: ClientHunt[];
  contacts?: Contact[];
}

export interface ClientHunt {
  id: string;
  clientId: string;
  status: string; // RUNNING | DONE | FAILED
  location?: string | null;
  trigger: string; // MANUAL | AUTO
  found: number;
  imported: number;
  queries?: string | null;
  results?: string | null;
  error?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

// Sellbird-style autonomous AI Hunter agent
export interface HunterFilters {
  leadType?: string;
  businessSize?: string;
  hasPhone?: boolean;
  hasEmail?: boolean;
  hasWebsite?: boolean;
  hint?: string;
  cities?: string[]; // auto-rotate list - hunter walks one city per run
}

export interface HunterRun {
  id: string;
  configId: string;
  trigger: string; // SCHEDULED | MANUAL
  status: string; // RUNNING | DONE | FAILED
  leadsFound: number;
  leadsImported: number;
  leadsEnrolled: number;
  provider?: string | null;
  usedSearch: boolean;
  queries?: string | null; // JSON string[]
  importedNames?: string | null; // JSON string[]
  note?: string | null;
  error?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

export interface HunterConfig {
  id: string;
  name: string;
  enabled: boolean;
  businessTypes: string; // comma separated
  country: string;
  state?: string | null;
  city?: string | null;
  area?: string | null;
  pincode?: string | null;
  filters?: string | null; // JSON HunterFilters
  intervalMinutes: number;
  maxLeadsPerRun: number;
  minScore: number;
  autoImport: boolean;
  autoEnroll: boolean;
  autoRotate?: boolean; // walks the filters.cities list one city per run
  assignedMemberId?: string | null;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastFound: number;
  lastImported: number;
  totalFound: number;
  totalImported: number;
  createdAt: string;
  runs?: HunterRun[]; // last 5 runs (from GET /api/hunter)
}

export interface HunterProviders {
  glm: boolean;
  claude: boolean;
  openrouter: boolean;
  openrouterModel: string;
  gemini: boolean;
  nvidia: boolean;
  sdk: boolean;
  glmModel: string;
  claudeModel: string;
}
