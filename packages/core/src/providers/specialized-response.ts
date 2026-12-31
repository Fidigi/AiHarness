import type { SpecializedModelOptions } from './specialized-models.js';

// Keep the host callback out of the options passed to arbitrary finite adapters.
export const specializedObservers = new WeakMap<SpecializedModelOptions, NonNullable<SpecializedModelOptions['onResponse']>>();
export const specializedResponse = Symbol('specializedResponse');

export function specializedObserver(options: SpecializedModelOptions): SpecializedModelOptions['onResponse'] {
  return specializedObservers.get(options) ?? Object.getOwnPropertyDescriptor(options, 'onResponse')?.value;
}
