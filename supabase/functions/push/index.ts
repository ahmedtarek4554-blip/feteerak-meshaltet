import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const expectedSecret = Deno.env.get("PUSH_WEBHOOK_SECRET");
  const suppliedSecret = req.headers.get("x-webhook-secret");
  if (!expectedSecret || suppliedSecret !== expectedSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const payload = await req.json();
    if (payload?.type !== "INSERT" || payload?.table !== "orders" || !payload?.record?.id) {
      return Response.json({ ignored: true }, { headers: corsHeaders });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Supabase server environment is not configured");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: rows, error } = await supabase
      .from("admin_push_tokens")
      .select("expo_push_token");

    if (error) throw error;

    const tokens = (rows || [])
      .map((row: { expo_push_token: string }) => row.expo_push_token)
      .filter((token: string) => typeof token === "string" && (token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[")));

    if (!tokens.length) {
      return Response.json({ sent: 0, reason: "No admin devices registered" }, { headers: corsHeaders });
    }

    const orderId = String(payload.record.id).slice(0, 8);
    const amount = Number(payload.record.total_amount || 0).toFixed(2);
    const messages = tokens.map((to: string) => ({
      to,
      title: "طلب جديد وصل 🍽️",
      body: `طلب جديد رقم ${orderId} بقيمة ${amount} ريال`,
      sound: "default",
      priority: "high",
      channelId: "orders",
      data: { orderId: payload.record.id },
    }));

    const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Accept": "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(messages),
    });

    const expoResult = await expoResponse.json();
    if (!expoResponse.ok) {
      return Response.json({ error: "Expo push request failed", details: expoResult }, {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return Response.json({ sent: messages.length, result: expoResult }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unknown error" }, {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
