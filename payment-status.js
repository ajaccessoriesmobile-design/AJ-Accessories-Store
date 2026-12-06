(() => {
  const resultPage = document.querySelector("#payment-result");
  const icon = document.querySelector("#payment-result-icon");
  const eyebrow = document.querySelector("#payment-result-eyebrow");
  const title = document.querySelector("#payment-result-title");
  const message = document.querySelector("#payment-result-message");
  const orderElement = document.querySelector("#payment-result-order");
  const orderNumber = document.querySelector("#payment-result-order-number");
  const help = document.querySelector("#payment-result-help");

  function renderResult(state, label, heading, description, orderId = "") {
    resultPage.dataset.state = state;
    icon.textContent = state === "approved" ? "✓" : state === "rejected" ? "!" : "…";
    eyebrow.textContent = label;
    title.textContent = heading;
    message.textContent = description;
    orderElement.hidden = !orderId;
    orderNumber.textContent = orderId ? orderId.slice(0, 8).toUpperCase() : "";
    document.title = `${heading} | AJ Accessories`;
  }

  function renderUnavailable(heading, description) {
    renderResult("unavailable", "ORDER UPDATE", heading, description);
  }

  async function loadPaymentResult() {
    const client = window.ajSupabase;
    if (!client) {
      renderUnavailable("We can’t check your payment yet", window.ajSupabaseError || "Please try again later.");
      return;
    }

    const orderId = new URLSearchParams(window.location.search).get("order_id");
    if (!orderId) {
      renderUnavailable("We couldn’t find that order", "Return to the store, sign in, and open Orders to view your payment update.");
      return;
    }

    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      renderUnavailable("Please sign in to view this update", "Use the same account you used to place the order, then open Orders in the storefront.");
      return;
    }

    const { data: order, error } = await client.from("orders")
      .select("id, payment_method, payment_status")
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) {
      renderUnavailable("We couldn’t find that order", "This order isn’t available under your signed-in account. Return to the store and check Orders.");
      return;
    }

    if (order.payment_method !== "manual_online") {
      renderUnavailable("This order has no online payment update", "Cash-on-delivery orders can be reviewed from Orders in the storefront.");
      return;
    }

    if (order.payment_status === "approved") {
      renderResult(
        "approved",
        "PAYMENT APPROVED",
        "Thank you for your order.",
        "Your payment is confirmed, and your order is being prepared. Thank you for choosing AJ Accessories—we look forward to seeing you again.",
        order.id
      );
      help.textContent = "We’re grateful you chose AJ Accessories. See you again soon.";
      return;
    }

    if (order.payment_status === "rejected") {
      renderResult(
        "rejected",
        "PAYMENT NOT APPROVED",
        "There’s an issue with this payment.",
        "We couldn’t verify the submitted transfer, so this order was not approved. If you already sent money, please don’t transfer again until you’ve checked with the store through its official channel.",
        order.id
      );
      help.textContent = "You can return to the storefront and open Orders to review this order.";
      return;
    }

    if (order.payment_status === "pending") {
      renderResult(
        "pending",
        "PAYMENT UNDER REVIEW",
        "We’ve received your payment details.",
        "Your receipt is still being reviewed, so the payment isn’t approved yet. Please check Orders later for an update.",
        order.id
      );
      help.textContent = "Thank you for your patience while AJ Accessories reviews your payment.";
      return;
    }

    renderUnavailable("We couldn’t confirm this payment", "Return to the store and check Orders for the latest status.");
  }

  loadPaymentResult().catch((error) => {
    console.error("Could not load payment result.", error);
    renderUnavailable("We couldn’t check the payment status", error.message || "Please return to the store and try again from Orders.");
  });
})();
