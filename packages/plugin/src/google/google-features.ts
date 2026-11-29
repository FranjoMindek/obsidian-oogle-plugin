export const GOOGLE_FEATURES = ["tasks", "calendar", "drive"] as const;

export type GoogleFeature = (typeof GOOGLE_FEATURES)[number];

export const GOOGLE_FEATURE_DISPLAY_NAMES: Record<GoogleFeature, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  drive: "Drive",
};

/** Always requested, to know which account was connected. */
export const ACCOUNT_IDENTITY_SCOPES = ["openid", "email"] as const;

export const GOOGLE_FEATURE_SCOPES: Record<GoogleFeature, readonly string[]> = {
  tasks: ["https://www.googleapis.com/auth/tasks"],
  calendar: [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  ],
  drive: ["https://www.googleapis.com/auth/drive.file"],
};

export function scopesToRequestForFeatures(
  features: readonly GoogleFeature[],
): string[] {
  const scopes = features.flatMap((feature) => GOOGLE_FEATURE_SCOPES[feature]);
  return [...new Set([...ACCOUNT_IDENTITY_SCOPES, ...scopes])];
}

/** Features whose scopes were all granted. Users can untick single scopes. */
export function featuresFullyGrantedByScopes(
  grantedScopes: readonly string[],
): GoogleFeature[] {
  const granted = new Set(grantedScopes);
  return GOOGLE_FEATURES.filter((feature) =>
    GOOGLE_FEATURE_SCOPES[feature].every((scope) => granted.has(scope)),
  );
}
