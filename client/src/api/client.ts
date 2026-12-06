export class ApiRequestError extends Error {
  constructor(message: string, readonly retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: "include",
    headers: { ...(isFormData ? {} : { "Content-Type": "application/json" }), ...options.headers },
  });
  const body: { success: boolean; data?: T; error?: { message: string } } = await response.json();
  if (!response.ok || !body.success || body.data === undefined) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    const retryAfterSeconds = response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null;
    throw new ApiRequestError(body.error?.message ?? "Request failed.", retryAfterSeconds);
  }
  return body.data;
}
