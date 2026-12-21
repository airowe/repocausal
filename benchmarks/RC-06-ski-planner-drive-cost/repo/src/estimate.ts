import { roadMiles } from "./geo";
import type { Confidence, LineItem, PricedItem, PriceRange, Resort, TripEstimate, TripInput } from "./types";
export const DRIVE_COST_PER_MILE = 0.25;
const perPerson = (label: string, priced: PricedItem, party: number): LineItem => ({ label, range: { low: priced.range.low * party, high: priced.range.high * party } });
const sum = (items: LineItem[]): PriceRange => items.reduce((total, { range }) => ({ low: total.low + range.low, high: total.high + range.high }), { low: 0, high: 0 });

export function estimateTrip(resort: Resort, input: TripInput): TripEstimate {
  if (!Number.isInteger(input.partySize) || input.partySize < 1) throw new Error("partySize must be a positive integer");
  const priced: { label: string; item: PricedItem }[] = [{ label: "Lift tickets", item: resort.liftTicket }];
  if (!input.ownsGear) priced.push({ label: "Rentals", item: resort.rental });
  if (input.wantsLesson) priced.push({ label: "Lessons", item: resort.lesson });
  const miles = roadMiles(input.origin, resort);
  const driveCost = miles * DRIVE_COST_PER_MILE;
  const lineItems: LineItem[] = [
    ...priced.map(({ label, item }) => perPerson(label, item, input.partySize)),
    { label: "Driving (round trip)", range: { low: driveCost, high: driveCost } }
  ];
  const confidence: Confidence = priced.every(({ item }) => item.confidence === "verified") ? "verified" : "estimate";
  return { resortId: resort.id, resortName: resort.name, roadMiles: miles, lineItems, total: sum(lineItems), confidence };
}
