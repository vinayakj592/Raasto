import type { FastifyRequest } from 'fastify';
import { validateRaastoName } from '@raasto/shared';
import { ApiError } from './errors.js';

/** Returns the normalized raasto name from the :name route param, or throws 400. */
export function requireRaastoName(req: FastifyRequest): string {
  const { name } = req.params as { name: string };
  const result = validateRaastoName(name ?? '');
  if (!result.ok) {
    throw new ApiError(400, 'RAASTO_NAME_INVALID', result.reason);
  }
  return result.name;
}
