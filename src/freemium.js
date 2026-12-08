export const FREE_CAP = 25;
export const PAID_CAP = 500;
export const PPE_EVENT_NAME = 'saas-item';

export async function computeEffectiveMaxItems({
  requestedMax,
  isAtHome = false,
  userIsPaying = false,
  chargingManager = null
} = {}) {
  const isFreePlatformUser = Boolean(isAtHome) && userIsPaying !== '1' && userIsPaying !== true;
  const hardCap = isFreePlatformUser ? FREE_CAP : PAID_CAP;
  const validInput =
    requestedMax !== null &&
    requestedMax !== undefined &&
    requestedMax !== '' &&
    typeof requestedMax !== 'boolean' &&
    Number.isFinite(Number(requestedMax));
  const parsed = validInput ? Math.floor(Number(requestedMax)) : FREE_CAP;
  let effectiveMax = Math.min(Math.max(parsed, 1), hardCap);

  const isPpe = Boolean(chargingManager?.getPricingInfo?.()?.isPayPerEvent);
  if (isPpe && typeof chargingManager?.calculateMaxEventChargeCountWithinLimit === 'function') {
    const affordable = await chargingManager.calculateMaxEventChargeCountWithinLimit(PPE_EVENT_NAME);
    if (typeof affordable === 'number' && Number.isFinite(affordable) && affordable >= 0) {
      effectiveMax = Math.min(effectiveMax, Math.floor(affordable));
    }
  }

  return {
    isFreePlatformUser,
    isPpe,
    requestedMax: parsed,
    effectiveMax
  };
}

export function sliceToChargedCount(records, chargeResult, isPpe) {
  if (!isPpe) return records;
  const count = typeof chargeResult?.chargedCount === 'number'
    ? Math.max(0, Math.floor(chargeResult.chargedCount))
    : 0;
  return records.slice(0, count);
}