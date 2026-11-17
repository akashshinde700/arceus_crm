// Shared type definitions for Arceus CRM
export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string; // ADMIN | MANAGER | REP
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
  assignedToId?: string | null;
  assignedTo?: TeamMember | null;
  createdAt: string;
  updatedAt: string;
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
  status: string;
  contactId?: string | null;
  contact?: Contact | null;
  dealId?: string | null;
  sentById?: string | null;
  sentBy?: TeamMember | null;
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
export const LEAD_SOURCES = ["MANUAL", "GOOGLE_MAPS", "INDIA_MART", "TRADE_FAIR", "REFERRAL", "WEBSITE", "WHATSAPP", "CAMPAIGN", "IMPORT"] as const;
export const FOLLOWUP_TYPES = ["CALL", "EMAIL", "WHATSAPP", "MEETING", "SITE_VISIT", "TASK"] as const;
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export const TEAM_ROLES = ["ADMIN", "MANAGER", "REP"] as const;

export type ViewId =
  | "dashboard"
  | "leads"
  | "pipeline"
  | "followups"
  | "email"
  | "whatsapp"
  | "team"
  | "settings";
