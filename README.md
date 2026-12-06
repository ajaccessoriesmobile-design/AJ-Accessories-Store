# AJ Accessories

Static storefront with Supabase email/password and Google sign-in, a user-owned cart, order placement, and a role-protected administration page. Sign-in uses the normal first-factor session; authenticator-app MFA is not part of this project.

## Supabase setup

1. In `supabase-client.js`, replace `YOUR_PROJECT_ID` and `YOUR_SUPABASE_PUBLISHABLE_KEY` with the project URL and publishable (browser-safe) key from Supabase Project Settings → API.
2. In the Supabase SQL Editor, run `supabase/schema.sql`, then run `supabase/payment-tracking-upgrade.sql`, `supabase/cod-payment-status-upgrade.sql`, and `supabase/payment-qr-storage.sql` in that order. If you previously applied `supabase/auth-mfa-upgrade.sql`, run `supabase/remove-mfa-upgrade.sql` once afterward to restore the normal first-factor policies without changing customer or order records.
3. Configure Supabase Auth email confirmation and allowed redirect URLs for your Live Server address and deployed site. The email/password form accepts Gmail addresses; Google sign-in also requires enabling the Google provider in Supabase Auth and configuring its OAuth client ID and secret. Add the Supabase callback URL shown in the provider settings to your Google OAuth client's authorized redirect URIs.
4. Open the storefront through Live Server (or your web host), create an account, and confirm its email. Do not open `index.html` directly with a `file://` URL; Supabase sign-in requires an HTTP origin.
5. In `supabase/bootstrap-admin.sql`, replace `REPLACE_WITH_ADMIN_EMAIL` with that confirmed account's email and run the file manually in the Supabase SQL Editor.
6. Visit `admin.html` and sign in with that account.
7. In Products & categories, set confirmed PKR prices, stock, categories, and image URLs before customers can add items or place orders.

Authenticator-app MFA is not required by this application. Customers and administrators sign in with their normal configured provider. Email confirmation remains controlled separately by Supabase Auth settings. Supabase's MFA APIs being available does not by itself require users to complete MFA; this application no longer enrolls, challenges, verifies, or enforces a second factor. If you separately configured a custom MFA enforcement rule or restrictive AAL2 policy outside this repository, disable that rule too.

The browser uses only the Supabase publishable key. Never put a `service_role` key in this project. Row Level Security in `supabase/schema.sql` protects customer data and reserves administrator operations for users manually added to `admin_users`.

Online payment is a manual bank or wallet transfer, not an integrated payment gateway. Configure the payment details in the admin dashboard before accepting transfers; uploaded screenshots still require manual verification.

The payment QR image uploader accepts image formats identified by the browser (maximum 20 MB). If you already ran `supabase/payment-qr-storage.sql`, run the updated file again to apply the broader image-type and size limits. Sharing-page links such as Google Photos URLs are not direct image files and will not display as a QR code.

## Free website address with GitHub Pages

This repository includes a GitHub Actions workflow that publishes the static storefront when changes are pushed to `main`. The expected free address is `https://ajaccessoriesmobile-design.github.io/AJ-Accessories-Store/`; it will work after GitHub Pages is enabled and the first workflow run succeeds.

In the repository settings, open **Pages** and set the publishing source to **GitHub Actions**. The project is currently only local until its files and workflow are pushed to GitHub. On GitHub Free, Pages is available for public repositories; private repository availability depends on the account plan. In Supabase Auth settings, set the Site URL to the Pages address and add that address (and its subpaths) to the allowed redirect URLs.

This free address uses GitHub's domain. A custom `.com` or `.pk` address requires purchasing a domain and configuring its DNS.

## Admin capabilities

- Add, update, hide, and remove products, categories, and promotions.
- Update homepage messaging and Founder profile content.
- Review customer contact records and order details.
- Configure the account name, bank or wallet, account number, upload a QR image, and set checkout instructions shown to customers.
- Review online-payment screenshots and approve or reject transfers.

Customers choose cash on delivery or online payment at checkout. COD remains due until an administrator confirms cash collection with **Mark COD as paid**; both the customer and admin then see it as paid. Online orders require a receipt screenshot stored in the private `payment-proofs` bucket and remain under review until an administrator approves or rejects the payment. Customers can open **Orders** in the storefront to see their items and payment status; approved or rejected online payments link to separate outcome pages, which verify the order status for the signed-in customer. Pending payments are never presented as approved. The site does not display delivery locations or tracking milestones.

Product images are managed with image URLs. Customer authentication credentials are not exposed in the dashboard. Account role changes must be done manually in Supabase.

## Local development

Serve the project root using VS Code Live Server or another static web server, then use the HTTP address it provides (for example, `http://127.0.0.1:5500/`). The Supabase JavaScript client is loaded from jsDelivr; no build step or paid framework is required. Supabase requests time out after 20 seconds and display an error instead of leaving the form stuck. If sign-up times out, check the browser console/network panel and the project's Supabase Auth email-provider and redirect settings.


## Email-code sign-in and password recovery

The storefront supports passwordless email-code sign-in for existing confirmed accounts and 6-digit email-code password recovery. In Supabase Dashboard → Authentication → Email Templates, configure the **Magic Link** template to display the one-time code using `{{ .Token }}` (rather than only a confirmation URL), and configure the **Reset Password** template to display `{{ .Token }}` as well. Keep the email address and code visible in each message. Test delivery and spam filtering before enabling this for customers. The existing email/password and Google sign-in methods remain available. Password recovery updates the account password after the recovery code is verified.
