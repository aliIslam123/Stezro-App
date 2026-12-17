/** An expected failure. The app error handler turns it into { error, message, messageAr }. */
export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public messageAr?: string
  ) {
    super(message);
  }
}

export function fail(statusCode: number, code: string, message: string, messageAr?: string): never {
  throw new ApiError(statusCode, code, message, messageAr);
}

export const notFound = (what = "Item"): never => fail(404, "NOT_FOUND", `${what} was not found`, "العنصر غير موجود");
export const forbidden = (): never =>
  fail(403, "FORBIDDEN", "You do not have access to this item", "ليس لديك صلاحية للوصول إلى هذا العنصر");
