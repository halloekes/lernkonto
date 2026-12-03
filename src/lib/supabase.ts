import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export interface Profile {
  id: string;
  family_id: string;
  role: "parent" | "child";
  display_name: string;
  grade: number | null;
  login_email: string | null;
  /** Hauptkonto der Familie: pflegt, wer welches Kind verwaltet, und die familienweiten Werte. */
  is_owner?: boolean;
  /** Kinderansicht: Farbschema und Profil-Emoji (SPEC-belohnungen 7) */
  theme?: string;
  avatar?: string | null;
}
