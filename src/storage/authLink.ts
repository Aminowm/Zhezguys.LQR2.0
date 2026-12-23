// Links from Supabase e-mails open the site with the result in the address:
//   #access_token=…&type=recovery        a "forgot password" link
//   #error=access_denied&error_code=…    an old or already used link
// Read it before the router and the Supabase client change the address.
const params = new URLSearchParams(window.location.hash.replace(/^#\/?/, "") + "&" + window.location.search.slice(1));

export const authLink = {
  recovery: params.get("type") === "recovery" && params.has("access_token"),
  expired: params.has("error_code") || params.get("error") === "access_denied",
};

if (authLink.expired) window.history.replaceState(null, "", window.location.pathname + "#/login");
