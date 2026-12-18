import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return Response.json({ error: "Server is not configured" }, { status: 500 });

  const authHeader = req.headers.get("Authorization") || "";
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createClient(url, service, { auth: { persistSession: false } });
  // Remove user-owned objects before deleting auth.users; Auth refuses deletion while objects remain owned.
  const bucket = "listing-images";
  const { data: objects, error: listError } = await admin.storage.from(bucket).list(user.id, { limit: 1000 });
  if (listError) return Response.json({ error: "Could not enumerate account files", detail: listError.message }, { status: 500 });
  if (objects?.length) {
    const paths = objects.filter(x => x.name && x.name !== ".emptyFolderPlaceholder").map(x => `${user.id}/${x.name}`);
    if (paths.length) {
      const { error: removeError } = await admin.storage.from(bucket).remove(paths);
      if (removeError) return Response.json({ error: "Could not remove account files", detail: removeError.message }, { status: 500 });
    }
  }
  // Tables with FK ON DELETE CASCADE are removed with the Auth user.
  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) return Response.json({ error: "Account deletion failed", detail: deleteError.message }, { status: 500 });
  return Response.json({ success: true, deletedUserId: user.id });
});
