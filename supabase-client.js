(() => {
  const projectUrl = "https://pyumyeynkyjpzbscdgus.supabase.co";
  const publishableKey = "sb_publishable_B5_ToQX998gXhowda4YLhg_iElbNx_9";
  const requestTimeoutMs = 20000;

  function fetchWithTimeout(input, init = {}) {
    const controller = new AbortController();
    const callerSignal = init.signal;
    let timedOut = false;
    const forwardAbort = () => controller.abort();

    if (callerSignal?.aborted) {
      forwardAbort();
    } else {
      callerSignal?.addEventListener("abort", forwardAbort, { once: true });
    }

    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, requestTimeoutMs);

    return window.fetch(input, { ...init, signal: controller.signal })
      .catch((error) => {
        if (timedOut) {
          throw new Error("Supabase request timed out. Check your connection and try again.");
        }
        throw error;
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        callerSignal?.removeEventListener("abort", forwardAbort);
      });
  }

  if (
    !window.supabase?.createClient ||
    projectUrl.includes("YOUR_PROJECT_ID") ||
    publishableKey.includes("YOUR_SUPABASE_PUBLISHABLE_KEY")
  ) {
    window.ajSupabase = null;
    window.ajSupabaseError = "Add your Supabase project URL and publishable key in supabase-client.js.";
    return;
  }

  if (window.location.protocol === "file:") {
    window.ajSupabase = null;
    window.ajSupabaseError = "Open AJ Accessories through Live Server, not a file:// URL, to use sign-in.";
    return;
  }

  window.ajSupabase = window.supabase.createClient(projectUrl, publishableKey, {
    global: { fetch: fetchWithTimeout },
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true
    }
  });
  window.ajSupabaseError = "";
})();
