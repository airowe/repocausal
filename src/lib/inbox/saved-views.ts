import { z } from "zod";
import type { InboxSort } from "./pagination";

export const SavedViewSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(60),
  query: z.string(),
  source: z.string(),
  assignee: z.string(),
  tag: z.string(),
  sort: z.enum(["newest", "oldest", "severity", "occurrences", "priority"]),
  pageSize: z.number().int().positive(),
  createdAt: z.string()
});
export type SavedView = z.infer<typeof SavedViewSchema>;
const ViewsSchema = z.array(SavedViewSchema);

export function parseSavedViews(raw: string | null): SavedView[] {
  if (!raw) return [];
  try { return ViewsSchema.parse(JSON.parse(raw)).slice(0, 20); } catch { return []; }
}

export function serializeSavedViews(views: SavedView[]): string {
  return JSON.stringify(ViewsSchema.parse(views).slice(0, 20));
}

export function upsertSavedView(views: SavedView[], view: SavedView): SavedView[] {
  return [view, ...views.filter((item) => item.id !== view.id && item.name.toLowerCase() !== view.name.toLowerCase())].slice(0, 20);
}

export function removeSavedView(views: SavedView[], id: string): SavedView[] {
  return views.filter((item) => item.id !== id);
}

export function viewSort(value: string): InboxSort {
  return ["newest", "oldest", "severity", "occurrences", "priority"].includes(value) ? value as InboxSort : "newest";
}
