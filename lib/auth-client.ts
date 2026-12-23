"use client";

import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";
import { adminClient, emailOTPClient, twoFactorClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  plugins: [adminClient(), twoFactorClient({
    // Bir siteye girerken adresteki bilgiler ikinci adımda da gerekir; yoksa kişi siteye dönemez.
    onTwoFactorRedirect: () => { window.location.href = `/two-factor${window.location.search}`; },
  }), emailOTPClient(), oauthProviderClient()],
});
