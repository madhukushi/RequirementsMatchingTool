/** Set at build time by vite.main.config.ts. False in a release build, so the sample data is left out. */
declare const __DEMO_MODE__: boolean;
/** Google desktop sign-in settings from .env at build time. Empty when not set. The client id is not a secret. */
declare const __GOOGLE_CLIENT_ID__: string;
declare const __GOOGLE_CLIENT_SECRET__: string;
/** Microsoft desktop sign-in settings from .env at build time. */
declare const __MICROSOFT_CLIENT_ID__: string;
declare const __MICROSOFT_TENANT__: string;
