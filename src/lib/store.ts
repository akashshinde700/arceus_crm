"use client";

import { create } from "zustand";
import type { ViewId } from "./types";

interface EmailTarget {
  contactId?: string | null;
  name?: string | null;
  email?: string | null;
}

interface WaTarget {
  contactId?: string | null;
  name?: string | null;
  phone?: string | null;
}

/** A lead the quick "Schedule follow-up" dialog is opened for. */
export interface FollowUpLead {
  id: string;
  name: string;
  status?: string;
  doNotContact?: boolean | null;
}

interface CrmState {
  view: ViewId;
  setView: (v: ViewId) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebarCollapsed: () => void;
  /** Contact detail drawer target */
  focusContactId: string | null;
  openContact: (id: string) => void;
  closeContact: () => void;
  /** Cross-view compose targets (e.g. click "Email" on a lead row) */
  emailTarget: EmailTarget | null;
  openComposeEmail: (t: EmailTarget) => void;
  closeComposeEmail: () => void;
  waTarget: WaTarget | null;
  openWhatsApp: (t: WaTarget) => void;
  closeWhatsApp: () => void;
  /** Current demo "logged in" team member */
  currentUserId: string | null;
  setCurrentUserId: (id: string) => void;
  /** Signed-in user is an admin (AI Hunter / Lead Scraper / AI Team / lead assignment) */
  isAdmin: boolean;
  setIsAdmin: (v: boolean) => void;
  /** Leads picked on the Leads page, handed to Bulk Campaigns as the audience */
  campaignPresetIds: string[] | null;
  openCampaignFor: (ids: string[]) => void;
  clearCampaignPreset: () => void;
  /** Leads the quick "Schedule follow-up" dialog is open for (null = closed) */
  followUpLeads: FollowUpLead[] | null;
  openFollowUpFor: (leads: FollowUpLead[]) => void;
  closeFollowUp: () => void;
  /** Increment to notify views to refetch */
  dataVersion: number;
  bumpDataVersion: () => void;
}

export const useCrmStore = create<CrmState>((set) => ({
  view: "dashboard",
  setView: (view) => set({ view, sidebarOpen: false }),
  sidebarOpen: false,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  sidebarCollapsed: false,
  toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  focusContactId: null,
  openContact: (id) => set({ focusContactId: id }),
  closeContact: () => set({ focusContactId: null }),
  emailTarget: null,
  openComposeEmail: (t) => set({ emailTarget: t, view: "email" }),
  closeComposeEmail: () => set({ emailTarget: null }),
  waTarget: null,
  openWhatsApp: (t) => set({ waTarget: t, view: "whatsapp" }),
  closeWhatsApp: () => set({ waTarget: null }),
  currentUserId: null,
  setCurrentUserId: (id) => set({ currentUserId: id }),
  isAdmin: false,
  setIsAdmin: (isAdmin) => set({ isAdmin }),
  campaignPresetIds: null,
  openCampaignFor: (ids) => set({ campaignPresetIds: ids, view: "campaigns", sidebarOpen: false }),
  clearCampaignPreset: () => set({ campaignPresetIds: null }),
  followUpLeads: null,
  openFollowUpFor: (leads) => set({ followUpLeads: leads.length ? leads : null }),
  closeFollowUp: () => set({ followUpLeads: null }),
  dataVersion: 0,
  bumpDataVersion: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
}));
