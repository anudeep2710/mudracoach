/**
 * The hackathon judges' shared account. It is an ordinary account (no admin screens); only its AI limits differ.
 * JUDGE_EMAIL overrides the address; "off" turns the exemption off. No imports here, so tests can load it.
 */
const DEFAULT_JUDGE_EMAIL = "judges@mudracoach.app";

export function getJudgeEmail(): string {
  const value = (process.env.JUDGE_EMAIL || DEFAULT_JUDGE_EMAIL).trim().toLowerCase();
  return value === "off" ? "" : value;
}

export function isJudgeEmail(email: string | null | undefined): boolean {
  const judge = getJudgeEmail();
  return Boolean(judge && email && email.trim().toLowerCase() === judge);
}

/** A daily ceiling far above what judging needs. It exists only so a leaked password cannot spend the whole budget. */
export const JUDGE_DAILY_LIMIT = 1000;

/**
 * The limits for one account. "exempt" (the admin and the judges' account) means no lifetime limit and
 * calls that are neither counted in nor stopped by the shared daily total.
 */
export function quotaLimits(
  who: { isAdmin: boolean; isJudge: boolean },
  config: { userDailyLimit: number; userLifetimeLimit: number; adminDailyLimit: number }
): { daily: number; lifetime: number | null; exempt: boolean } {
  if (who.isJudge) return { daily: JUDGE_DAILY_LIMIT, lifetime: null, exempt: true };
  if (who.isAdmin) return { daily: config.adminDailyLimit, lifetime: null, exempt: true };
  return { daily: config.userDailyLimit, lifetime: config.userLifetimeLimit, exempt: false };
}
