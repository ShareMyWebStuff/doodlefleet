"use client";

import { createAuthClient } from "better-auth/react";

// Same-origin requests keep cookies and callback URLs on this deployment.
export const authClient = createAuthClient();
