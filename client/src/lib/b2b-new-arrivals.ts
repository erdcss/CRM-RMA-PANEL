/** Products receive the label for 24 hours after an eligible arrival event. */
export const NEW_ARRIVAL_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * Use the persisted product creation timestamp, never updated_at: editing,
 * changing stock or setting a campaign must not restart the new-arrival window.
 */
export function newArrivalExpiry(createdAt: string | null | undefined): number | null {
  if (!createdAt || typeof createdAt !== "string") return null;
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return null;
  const expires = created + NEW_ARRIVAL_DURATION_MS;
  return Number.isFinite(expires) ? expires : null;
}

export function isNewArrival(createdAt: string | null | undefined, now = Date.now()): boolean {
  const expires = newArrivalExpiry(createdAt);
  if (expires === null || !Number.isFinite(now)) return false;
  const created = expires - NEW_ARRIVAL_DURATION_MS;
  // Future timestamps, absent dates and expired 24-hour windows show no label.
  return now >= created && now < expires;
}

// Latest eligible arrival event; future or malformed sale timestamps are ignored.
export function homepageArrivalTimestamp(product:{created_at?:string|null;new_arrival_at?:string|null},now=Date.now()):string|null|undefined {
 const dates=[product.created_at,product.new_arrival_at].filter((v):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=now);
 return dates.sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
}
