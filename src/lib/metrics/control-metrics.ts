export function tenantPauseSamples(controls: Record<string, { paused: boolean }>): Array<{ tenant: string; paused: number }> {
  return Object.entries(controls).sort(([a], [b]) => a.localeCompare(b)).map(([tenant, control]) => ({ tenant, paused: control.paused ? 1 : 0 }));
}
