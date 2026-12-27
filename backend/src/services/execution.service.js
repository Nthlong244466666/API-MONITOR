import { prisma } from '../lib/prisma.js';
import { resolveRequest, extractJson } from './workflowVariables.js';
import { decryptRequestForExecution } from '../lib/secretsVault.js';
import { HttpError } from '../utils/HttpError.js';
import { safeHttpRequest } from '../lib/safeHttpClient.js';
import { validateOneResponse, saveValidation } from './contract.service.js';
import { parseMockUrl } from '../lib/mockEngine.js';
import { dispatchMockRequest } from './mockServers.service.js';
import { validateTargetUrl, UnsafeTargetError } from '../lib/ssrfGuard.js';
import { sanitizeResponse } from '../lib/responseSanitizer.js';
import { evaluateAssertions } from './assertion.service.js';
import { withExecutionSlot } from '../middleware/executionLimit.middleware.js';

function scope(userId, workspaceId, projectId) {
  return {
    projectId,
    project: { is: { workspaceId, workspace: { is: { ownerId: userId } } } },
  };
}

function errorCode(error) {
  const code = error?.code;
  if (code === 'TIMEOUT' || code === 'ETIMEDOUT') return 'TIMEOUT';
  if (code === 'RESPONSE_TOO_LARGE') return 'RESPONSE_TOO_LARGE';
  if (code === 'DNS_ERROR' || code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'DNS_ERROR';
  if (code === 'INVALID_REQUEST_CONFIG') return 'INVALID_REQUEST_CONFIG';
  if (code === 'MOCK_STATE_CONFLICT') return 'MOCK_STATE_CONFLICT';
  if (typeof code === 'string' && code.startsWith('EXTRACTION_')) return code;
  if (
    [
      'ECONNRESET',
      'ECONNREFUSED',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'ERR_TLS_CERT_ALTNAME_INVALID',
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'CERT_HAS_EXPIRED',
    ].includes(code)
  )
    return 'NETWORK_ERROR';
  return 'NETWORK_ERROR';
}

export async function executeSavedRequest(userId, workspaceId, projectId, requestId, workflow = null) {
  return withExecutionSlot(
    userId,
    async () => {
      const saved = await prisma.apiRequest.findFirst({
        where: { id: requestId, ...scope(userId, workspaceId, projectId) },
        select: {
          id: true,
          name: true,
          method: true,
          updatedAt: true,
          url: true,
          headers: true,
          body: true,
          assertions: {
            select: {
              id: true,
              type: true,
              operator: true,
              target: true,
              expectedValue: true,
              isEnabled: true,
            },
          },
        },
      });
      if (!saved) throw new HttpError(404, 'REQUEST_NOT_FOUND', 'API request not found');
      // Recheck immutable request revision AFTER acquiring the slot.
      if (
        workflow?.expectedUpdatedAt != null &&
        (saved.updatedAt?.getTime() !== workflow.expectedUpdatedAt ||
          saved.method !== workflow.expectedMethod)
      )
        throw new HttpError(409, 'REQUEST_CHANGED', 'Request changed after queueing');
      const decrypted = decryptRequestForExecution(saved);
      const target = workflow
        ? resolveRequest({ ...decrypted, url: workflow.urlTemplate || decrypted.url }, workflow.values)
        : decrypted;

      // Unsafe targets are rejected BEFORE any network attempt or history record.
      // No invalid network address can be used to probe the server's internal network.
      const virtualMock = parseMockUrl(target.url);
      try {
        if (!virtualMock) validateTargetUrl(target.url);
      } catch (error) {
        if (error instanceof UnsafeTargetError) throw new HttpError(422, 'UNSAFE_TARGET', error.message);
        throw error;
      }

      let statusCode = null;
      let responseTimeMs = null;
      let responseBody = null;
      let responseHeaders = null;
      let assertionResults = [];
      let isSuccess = false;
      let errorMessage = null;
      let workflowValues = {};
      let contractValidation = null;
      const startedAt = performance.now();

      try {
        const result = virtualMock
          ? await dispatchMockRequest(userId, target)
          : await safeHttpRequest(target);
        statusCode = result.statusCode;
        responseTimeMs = result.responseTimeMs;
        const sanitized = sanitizeResponse(result.responseHeaders, result.responseBody);
        // Privacy-first: response body is NOT persisted. A sanitized JSON preview
        // is returned for the current request only, and never placed into logs.
        responseBody = sanitized.preview;
        responseHeaders = sanitized.headers;
        if (workflow?.extractRules?.length)
          workflowValues = extractJson(result.responseBody, workflow.extractRules);
        const evaluated = evaluateAssertions(saved.assertions, result);
        assertionResults = evaluated.items;
        isSuccess = evaluated.isSuccess;
        // v4.4 validates only in memory while response is available; never persists raw bodies.
        try {
          contractValidation = await validateOneResponse(userId, saved.id, {
            url: target.url,
            method: saved.method,
            statusCode,
            responseHeaders: result.responseHeaders,
            responseBody: result.responseBody,
          });
          if (contractValidation && !contractValidation.passed) {
            isSuccess = false;
            errorMessage = 'CONTRACT_VIOLATION';
          }
        } catch (contractError) {
          isSuccess = false;
          errorMessage = 'CONTRACT_VALIDATION_ERROR';
        }
      } catch (error) {
        if (error instanceof UnsafeTargetError) {
          throw new HttpError(422, 'UNSAFE_TARGET', error.message);
        }
        errorMessage = errorCode(error);
        responseTimeMs = Math.round(performance.now() - startedAt);
      }

      const execution = await prisma.requestExecution.create({
        data: {
          requestId: saved.id,
          statusCode,
          responseTimeMs,
          isSuccess,
          responseBody: null, // Never persist arbitrary sensitive response bodies.
          responseHeaders: responseHeaders ?? undefined,
          assertionResults,
          errorMessage,
        },
        select: { id: true, executedAt: true },
      });

      // This log is sanitized: paths and reason codes only, not response values.
      if (contractValidation) {
        try {
          await saveValidation(userId, saved.id, execution.id, statusCode, contractValidation);
        } catch (e) {
          console.error('[CONTRACT LOG]', e?.code || 'FAILED');
        }
      }
      return {
        executionId: execution.id,
        executedAt: execution.executedAt,
        statusCode,
        responseTimeMs,
        isSuccess,
        responseBody,
        responseHeaders,
        assertionResults,
        errorMessage,
        contractValidation: contractValidation
          ? {
              passed: contractValidation.passed,
              issueCount: contractValidation.issues.length,
              issues: contractValidation.issues,
            }
          : null,
        ...(workflow ? { workflowValues } : {}),
      };
    },
    workflow?.backgroundSlot
      ? { mode: 'wait', waitTimeoutMs: 35_000, shouldCancel: workflow.backgroundSlot.shouldCancel }
      : undefined,
  );
}
