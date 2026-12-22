// Gunakan createClient dari utils/supabase/client pada Client Component
// atau utils/supabase/server pada Server Component/Route Handler.
export { createClient as createBrowserSupabaseClient } from "../utils/supabase/client";
export { createClient as createServerSupabaseClient } from "../utils/supabase/server";
