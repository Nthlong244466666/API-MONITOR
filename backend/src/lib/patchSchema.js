import { z } from 'zod';

/**
 * A PATCH body describes the fields the client explicitly wants to change.
 * Zod 4 .partial() keeps the defaults from a POST schema, which can silently
 * update unrelated fields. Remove only the OUTER default of each POST field.
 * Nested defaults still apply when a nested object is explicitly provided.
 * No database, route or service semantics are changed here.
 */
export function patchSchemaWithoutDefaults(createSchema) {
  if (!createSchema?.shape || typeof createSchema.shape !== 'object') {
    throw new TypeError('Expected a Zod object schema');
  }
  const patchShape = Object.fromEntries(
    Object.entries(createSchema.shape).map(([name, original]) => {
      let field = original;
      while (field instanceof z.ZodDefault) field = field.unwrap();
      return [name, field.optional()];
    }),
  );
  return z
    .object(patchShape)
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
      message: 'Cần cung cấp ít nhất một trường để cập nhật.',
    });
}
