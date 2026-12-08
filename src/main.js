import { Actor } from 'apify';
import { fetchSaasIntel } from './saas_client.js';
import {
  PPE_EVENT_NAME,
  computeEffectiveMaxItems,
  sliceToChargedCount
} from './freemium.js';

await Actor.init();

try {
  const rawInput = await Actor.getInput();
  const safeInput = (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) ? rawInput : {};
  const {
    pricingUrls = ['https://github.com/pricing', 'https://linear.app/pricing'],
    changelogUrls = ['https://github.blog/changelog/feed/'],
    maxItems = 25
  } = safeInput;

  const env = Actor.getEnv?.() || {};
  const chargingManager = Actor.getChargingManager?.() || null;
  const {
    isFreePlatformUser,
    isPpe,
    requestedMax,
    effectiveMax
  } = await computeEffectiveMaxItems({
    requestedMax: maxItems,
    isAtHome: env.isAtHome,
    userIsPaying: env.userIsPaying ?? process.env.APIFY_USER_IS_PAYING,
    chargingManager
  });

  if (effectiveMax <= 0) {
    await Actor.setStatusMessage('Spending limit reached before fetching SaaS records.');
    await Actor.exit();
  } else {
    const { records, skipped } = await fetchSaasIntel({
      pricingUrls,
      changelogUrls,
      maxItems: effectiveMax
    });

    let recordsToPush = records;
    if (isPpe && records.length > 0) {
      const chargeResult = await Actor.charge({ eventName: PPE_EVENT_NAME, count: records.length });
      recordsToPush = sliceToChargedCount(records, chargeResult, true);
    }

    if (recordsToPush.length > 0) {
      await Actor.pushData(recordsToPush);
    }

    if (recordsToPush.length === 0 && skipped.length > 0) {
      await Actor.setStatusMessage(`No records returned (${skipped.length} URL(s) skipped or blocked).`);
    } else if (isFreePlatformUser && requestedMax > 25) {
      const msg = `Free plan trial limit: returned ${recordsToPush.length} of ${requestedMax} requested items (max 25 per free run). Upgrade to a paid Apify plan for up to 500 items per run.`;
      console.warn(msg);
      await Actor.setStatusMessage(msg);
    }

    console.log(`Fetched ${recordsToPush.length} public SaaS pricing & changelog records.`);
    await Actor.exit();
  }
} catch (err) {
  console.error('SaaS Pricing & Changelog Actor failed:', err?.message || err);
  await Actor.fail(err?.message || 'Failed to fetch SaaS pricing & changelog records.');
}