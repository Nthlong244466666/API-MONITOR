
import { prisma } from "./prisma.js";
import { HttpError } from "../utils/HttpError.js";

const MAX_RETRIES = 3;
const RETRYABLE_CODES = new Set(["P2034", "40001", "40P01"]);

// Prisma 7/adapter-pg can wrap PostgreSQL SQLSTATE beneath driverAdapterError.
// Inspect only explicit error metadata; never match arbitrary error.message text.
export function isRetryableTransactionError(error) {
  const queue = [error];
  const seen = new Set();
  while (queue.length && seen.size < 24) {
    const item = queue.shift();
    if (!item || typeof item !== 'object' || seen.has(item)) continue;
    seen.add(item);
    if ([item.code, item.sqlState, item.sqlstate, item.originalCode]
      .some(code => typeof code === 'string' && RETRYABLE_CODES.has(code))) return true;
    for (const key of ['meta', 'cause', 'driverAdapterError', 'originalError', 'innerError']) {
      if (item[key] && typeof item[key] === 'object') queue.push(item[key]);
    }
    if (Array.isArray(item.errors)) queue.push(...item.errors.slice(0, 8));
  }
  return false;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withSerializableTransaction(callback) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: "Serializable",
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      if (!isRetryableTransactionError(error)) {
        throw error;
      }

      if (attempt === MAX_RETRIES) {
        throw new HttpError(
          409,
          "TRANSACTION_CONFLICT",
          "Concurrent operation detected. Please retry."
        );
      }

      const waitMs = 20 * attempt + Math.random() * 30;
      await delay(waitMs);
    }
  }

  throw new HttpError(
    409,
    "TRANSACTION_CONFLICT",
    "Transaction retry limit reached."
  );
}
