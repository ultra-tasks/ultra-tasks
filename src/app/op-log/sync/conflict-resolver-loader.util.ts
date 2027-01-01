import type { Injector } from '@angular/core';
import type { ConflictResolutionService } from './conflict-resolution.service';

/** Resolve the existing DI singleton only when the async sync pipeline needs it. */
export const loadConflictResolver = async (
  injector: Injector,
): Promise<ConflictResolutionService> => {
  const { ConflictResolutionService } = await import('./conflict-resolution.service');
  return injector.get(ConflictResolutionService);
};
