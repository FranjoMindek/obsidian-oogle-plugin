import * as v from "valibot";

/**
 * Helpers for reading untrusted data (stored settings, API answers,
 * frontmatter) where one bad entry shouldn't throw away the rest.
 */

/** An array of the items `item` accepts; anything that isn't an array is `[]`. */
export function arrayOfValid<TItem extends v.GenericSchema>(item: TItem) {
  return v.pipe(
    v.fallback(v.array(v.unknown()), () => []),
    v.transform((items) =>
      items.flatMap((value) => {
        const result = v.safeParse(item, value);
        return result.success ? [result.output] : [];
      }),
    ),
  );
}

/** A string record of the values `value` accepts; anything else is `{}`. */
export function recordOfValid<TValue extends v.GenericSchema>(value: TValue) {
  return v.pipe(
    v.fallback(v.record(v.string(), v.unknown()), () => ({})),
    v.transform(
      (record) =>
        Object.fromEntries(
          Object.entries(record).flatMap(([key, entry]) => {
            const result = v.safeParse(value, entry);
            return result.success ? [[key, result.output] as const] : [];
          }),
        ) as Record<string, v.InferOutput<TValue>>,
    ),
  );
}

/** A non-empty string, or `undefined`. Google leaves out or blanks fields. */
export const optionalText = v.fallback(
  v.optional(
    v.pipe(
      v.string(),
      v.transform((text) => (text === "" ? undefined : text)),
    ),
  ),
  undefined,
);

/** A string, or `""` for anything else. */
export const textOrEmpty = v.fallback(v.string(), "");

/** Parses with a schema whose every field has a fallback; never throws. */
export function parseWithFallbacks<TSchema extends v.GenericSchema>(
  schema: TSchema,
  input: unknown,
): v.InferOutput<TSchema> {
  return v.parse(schema, v.parse(OBJECT_OR_EMPTY, input));
}

/** Any object as is; anything else as `{}`, so every field falls back. */
const OBJECT_OR_EMPTY = v.fallback(v.looseObject({}), () => ({}));

/** The parsed value, or `undefined` when the schema rejects it. */
export function parseOrUndefined<TSchema extends v.GenericSchema>(
  schema: TSchema,
  input: unknown,
): v.InferOutput<TSchema> | undefined {
  const result = v.safeParse(schema, input);
  return result.success ? result.output : undefined;
}

/** A page of a Google list endpoint: raw items and the next page's token. */
export const GOOGLE_LIST_PAGE_SCHEMA = v.object({
  items: v.fallback(v.array(v.unknown()), () => []),
  nextPageToken: optionalText,
});

/** Google's error answer: `{ error: { message } }`, possibly missing. */
export const GOOGLE_API_ERROR_SCHEMA = v.object({
  error: v.fallback(v.object({ message: optionalText }), () => ({
    message: undefined,
  })),
});
