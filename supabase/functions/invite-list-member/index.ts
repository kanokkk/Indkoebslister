import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return response({ error: "Supabase-funktionen mangler serverkonfiguration." }, 500);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return response({ error: "Du skal være logget ind for at invitere brugere." }, 401);
  }

  let payload: { list_id?: string; email?: string };
  try {
    payload = await request.json();
  } catch {
    return response({ error: "Ugyldig anmodning." }, 400);
  }
  const listId = payload.list_id?.trim();
  const email = payload.email?.trim().toLowerCase();
  if (!listId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listId)) {
    return response({ error: "Ugyldig indkøbsliste." }, 400);
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return response({ error: "Indtast en gyldig e-mailadresse." }, 400);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return response({ error: "Din login er ugyldig eller udløbet." }, 401);

  const { data: adminMembership, error: membershipError } = await adminClient
    .from("list_members")
    .select("role")
    .eq("list_id", listId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError) return response({ error: "Kunne ikke kontrollere administratoradgang." }, 500);
  if (adminMembership?.role !== "admin") {
    return response({ error: "Kun listens administrator kan invitere brugere." }, 403);
  }

  const { data: existingProfile, error: profileError } = await adminClient
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (profileError) return response({ error: "Kunne ikke kontrollere e-mailadressen." }, 500);
  if (existingProfile) {
    const { data: existingMembership, error: currentMembershipError } = await adminClient
      .from("list_members")
      .select("user_id")
      .eq("list_id", listId)
      .eq("user_id", existingProfile.id)
      .maybeSingle();
    if (currentMembershipError) return response({ error: "Kunne ikke kontrollere medlemskabet." }, 500);
    if (existingMembership) return response({ error: "Brugeren er allerede medlem af denne liste." }, 409);
  }

  let memberId = existingProfile?.id;
  let invited = false;
  if (!memberId) {
    const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email);
    if (error || !data.user) {
      return response({ error: error?.message || "Invitationen kunne ikke sendes." }, 400);
    }
    memberId = data.user.id;
    invited = true;
  }

  const { error: insertError } = await adminClient
    .from("list_members")
    .insert({ list_id: listId, user_id: memberId, role: "member" });
  if (insertError) return response({ error: "Brugeren blev fundet, men kunne ikke føjes til listen." }, 500);

  return response({
    message: invited ? "Invitationen er sendt." : "Den registrerede bruger er føjet til listen.",
    invited,
  });
});
