import { supabase } from "@/integrations/supabase/client";
import { supabaseRecycleApi } from "@/lib/recycle";
import { RecycleBin } from "@/components/admin/RecycleBin";

const api = supabaseRecycleApi(supabase);

/** Admin tab: records removed in the last 30 days, with one-tap restore. */
export function RecycleBinAdmin() {
  return <RecycleBin api={api} />;
}
