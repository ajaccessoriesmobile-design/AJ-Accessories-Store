(() => {
  const dialog = document.querySelector("#mfa-dialog");
  if (!dialog) return;

  const form = document.querySelector("#mfa-form");
  const title = document.querySelector("#mfa-title");
  const description = document.querySelector("#mfa-description");
  const enrollment = document.querySelector("#mfa-enrollment");
  const qrCode = document.querySelector("#mfa-qr-code");
  const secret = document.querySelector("#mfa-secret");
  const codeInput = document.querySelector("#mfa-code");
  const status = document.querySelector("#mfa-status");
  const submitButton = document.querySelector("#mfa-submit");
  const retryButton = document.querySelector("#mfa-retry");
  const cancelButton = document.querySelector("#mfa-cancel");

  let state = null;
  let activeUserId = null;
  let pendingSession = null;
  let preparation = null;
  let generation = 0;
  let onVerifiedCallback = null;

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function openDialog() {
    if (!dialog.open) dialog.showModal();
  }

  function clearDialog() {
    generation += 1;
    preparation = null;
    state = null;
    activeUserId = null;
    pendingSession = null;
    form.reset();
    enrollment.hidden = true;
    qrCode.removeAttribute("src");
    secret.textContent = "";
    retryButton.hidden = true;
    submitButton.hidden = false;
    submitButton.disabled = false;
    cancelButton.disabled = false;
    codeInput.disabled = false;
    setStatus("");
    if (dialog.open) dialog.close();
  }

  function showPreparationError(error, attempt) {
    if (attempt !== generation) return;
    state = null;
    enrollment.hidden = true;
    codeInput.disabled = true;
    submitButton.hidden = true;
    retryButton.hidden = false;
    retryButton.disabled = false;
    setStatus(error?.message || "Authenticator verification could not start. Try again.", true);
  }

  function showVerification(mode, factorId, attempt, totp) {
    if (attempt !== generation) return;
    state = { mode, factorId, attempt };
    title.textContent = mode === "enroll" ? "Set up your authenticator" : "Verify your sign-in";
    description.textContent = mode === "enroll"
      ? "Scan this QR code with an authenticator app, then enter the six-digit code it displays."
      : "Enter the six-digit code from your authenticator app to continue.";
    enrollment.hidden = mode !== "enroll";
    if (mode === "enroll") {
      const svg = totp.qr_code || "";
      qrCode.src = svg.startsWith("data:")
        ? svg
        : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      secret.textContent = totp.secret || "";
    } else {
      qrCode.removeAttribute("src");
      secret.textContent = "";
    }
    codeInput.disabled = false;
    submitButton.hidden = false;
    submitButton.disabled = false;
    retryButton.hidden = true;
    setStatus("");
    openDialog();
    codeInput.focus();
  }

  async function prepareVerification(attempt) {
    openDialog();
    title.textContent = "Securing your account";
    description.textContent = "Preparing authenticator verification…";
    enrollment.hidden = true;
    codeInput.disabled = true;
    submitButton.hidden = true;
    retryButton.hidden = true;
    setStatus("Please wait…");

    const { data, error } = await client.auth.mfa.listFactors();
    if (error) throw error;
    if (attempt !== generation) return;

    const verifiedTotp = (data.totp || []).find((factor) => factor.status === "verified");
    if (verifiedTotp) {
      showVerification("challenge", verifiedTotp.id, attempt);
      return;
    }

    const unfinishedFactors = (data.totp || []).filter((factor) => factor.status === "unverified");
    for (const factor of unfinishedFactors) {
      const { error: unenrollError } = await client.auth.mfa.unenroll({ factorId: factor.id });
      if (unenrollError) throw unenrollError;
      if (attempt !== generation) return;
    }

    const { data: enrollmentData, error: enrollmentError } = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "AJ Accessories authenticator"
    });
    if (enrollmentError) throw enrollmentError;
    if (attempt !== generation) return;
    if (!enrollmentData?.totp?.qr_code || !enrollmentData.totp.secret) {
      throw new Error("Supabase did not provide the authenticator setup details. Please try again.");
    }
    showVerification("enroll", enrollmentData.id, attempt, enrollmentData.totp);
  }

  async function ensureVerified(session) {
    if (!session) {
      clearDialog();
      return false;
    }

    const { data: assurance, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) {
      const attempt = ++generation;
      activeUserId = session.user.id;
      pendingSession = session;
      openDialog();
      showPreparationError(error, attempt);
      return false;
    }
    if (assurance.currentLevel === "aal2" && assurance.nextLevel === "aal2") {
      clearDialog();
      return true;
    }

    const userId = session.user.id;
    if (activeUserId === userId && dialog.open && state) return false;
    if (preparation?.userId === userId) {
      await preparation.promise;
      return false;
    }

    activeUserId = userId;
    pendingSession = session;
    const attempt = ++generation;
    const currentPreparation = {
      userId,
      promise: prepareVerification(attempt)
    };
    preparation = currentPreparation;
    try {
      await currentPreparation.promise;
    } catch (prepareError) {
      showPreparationError(prepareError, attempt);
    } finally {
      if (preparation === currentPreparation) preparation = null;
    }
    return false;
  }

  async function cancelAndSignOut() {
    cancelButton.disabled = true;
    setStatus("Signing out…");
    const attempt = generation;
    try {
      const { error } = await client.auth.signOut();
      if (attempt !== generation) return;
      if (error) throw error;
      clearDialog();
    } catch (error) {
      if (attempt === generation) {
        cancelButton.disabled = false;
        setStatus(error.message || "Could not sign out. Please try again.", true);
      }
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state || state.attempt !== generation) return;

    const attempt = generation;
    const code = codeInput.value.replace(/\D/g, "").slice(0, 6);
    if (!/^\d{6}$/.test(code)) {
      setStatus("Enter the six-digit code from your authenticator app.", true);
      return;
    }

    submitButton.disabled = true;
    cancelButton.disabled = true;
    setStatus("Verifying code…");
    try {
      const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({
        factorId: state.factorId
      });
      if (challengeError) throw challengeError;
      if (attempt !== generation) return;

      const { error: verifyError } = await client.auth.mfa.verify({
        factorId: state.factorId,
        challengeId: challenge.id,
        code
      });
      if (verifyError) throw verifyError;
      if (attempt !== generation) return;

      const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) throw assuranceError;
      if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
        throw new Error("The authenticator code was accepted, but the secure session could not be confirmed. Please try again.");
      }

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) throw new Error("Your sign-in session expired. Please sign in again.");
      clearDialog();
      if (typeof onVerifiedCallback !== "function") throw new Error("Sign-in verification is not ready. Please reload and try again.");
      await onVerifiedCallback(sessionData.session);
    } catch (error) {
      if (attempt === generation) {
        submitButton.disabled = false;
        cancelButton.disabled = false;
        setStatus(error.message || "Code verification failed. Check the code and try again.", true);
      }
    }
  });

  codeInput.addEventListener("input", () => {
    codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
  });

  retryButton.addEventListener("click", () => {
    retryButton.disabled = true;
    if (pendingSession) ensureVerified(pendingSession).catch((error) => {
      showPreparationError(error, generation);
    });
  });

  cancelButton.addEventListener("click", cancelAndSignOut);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    cancelAndSignOut();
  });

  const client = window.ajSupabase;
  window.ajAuthenticatorMfa = {
    ensureVerified,
    setOnVerified(callback) {
      onVerifiedCallback = callback;
    }
  };
})();
