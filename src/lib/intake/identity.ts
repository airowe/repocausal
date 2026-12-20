import { sha256 } from "@/lib/hash";
import type { IncidentSignal } from "./types";

function signalMaterial(signal: IncidentSignal): string {
  return [
    signal.source,
    signal.externalId,
    signal.fingerprint ?? "",
    signal.service ?? "",
    signal.title
  ].join("\0");
}

/** Identity written before tenant scoping. It remains readable so upgrades do not duplicate incidents. */
export function legacyIncidentDedupeKey(signal: IncidentSignal): string {
  return sha256(signalMaterial(signal));
}

/** New identities include the tenant so identical vendor signals remain independent. */
export function tenantIncidentDedupeKey(signal: IncidentSignal, tenant: string): string {
  return sha256([tenant, signalMaterial(signal)].join("\0"));
}

export function incidentIdForDedupeKey(dedupeKey: string): string {
  return dedupeKey.slice(0, 16);
}
