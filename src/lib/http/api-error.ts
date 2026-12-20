import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class PublicApiError extends Error {
  constructor(readonly status: number, message: string, readonly code: string) {
    super(message);
    this.name = "PublicApiError";
  }
}

export function publicError(status: number, code: string, message: string): PublicApiError {
  return new PublicApiError(status, message, code);
}

export function apiErrorResponse(error: unknown, fallback: { status: number; code: string; message: string }): NextResponse {
  if (error instanceof PublicApiError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json({ error: "Invalid request.", code: "INVALID_REQUEST", issues: error.issues }, { status: 400 });
  }
  console.error(`[api] ${fallback.code}: ${error instanceof Error ? error.name : "UnknownError"}`);
  return NextResponse.json({ error: fallback.message, code: fallback.code }, { status: fallback.status });
}
