<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Backend (beckend/)
- Orders persist in Supabase `pedidos` via service role key in Render env (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY); never in memory. Why: Render restarts wipe memory.
- Prices and delivery fee are computed server-side in beckend/pedidos.js; browser prices are ignored. Why: prevents tampering.
- Webhook approves only after fetching the payment from Mercado Pago and matching external_reference, BRL and amount. Why: never trust the notification.
- Tests: `node --test beckend/pedidos.test.js`.
- Admin endpoints validate Supabase Auth and the caller's own user_roles row before service-role access; browser guards alone are not authorization.
- Verify the signed query payment ID before webhook processing; use guarded pending-to-approved writes to prevent duplicate fulfillment.
- Checkout return confirms an order reference stored by the browser through the backend; URL status parameters never grant payment approval.
