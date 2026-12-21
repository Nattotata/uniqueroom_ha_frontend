import { z } from "zod";

// A small, data-only type descriptor the modules advertise in their
// discovery docs. The web compiles it to zod; the ESP just emits JSON
// (see puzzle_modules/mqtt_topics.md). Enums dominate, but the same
// machinery covers numbers, structured events and key/value text.

export type TypeDesc =
  | { kind: "enum"; values: string[] }
  | { kind: "int"; min?: number; max?: number }
  | { kind: "float"; min?: number; max?: number }
  | { kind: "bool" }
  | { kind: "integer"; min?: number; max?: number }
  | { kind: "number"; min?: number; max?: number }
  | { kind: "boolean" }
  | { kind: "string"; pattern?: string }
  | { kind: "json" }
  | { kind: "kv" }
  | { kind: "array"; of: TypeDesc }
  | { kind: "map"; of: TypeDesc }
  | { kind: "object"; fields?: Record<string, TypeDesc> };

const bounds = (
  schema: z.ZodTypeAny,
  type: { min?: number; max?: number },
): z.ZodTypeAny => {
  let out = schema;
  if (type.min !== undefined) {
    const min = type.min;
    out = out.refine((value) => Number(value) >= min, {
      message: `min ${min}`,
    });
  }
  if (type.max !== undefined) {
    const max = type.max;
    out = out.refine((value) => Number(value) <= max, {
      message: `max ${max}`,
    });
  }
  return out;
};

// "up=123 free=heap min=5" -> { up: "123", free: "heap", min: "5" }
const parseKv = (raw: string): Record<string, string> =>
  Object.fromEntries(
    raw
      .split(/\s+/)
      .filter(Boolean)
      .map((pair) => {
        const at = pair.indexOf("=");
        return at === -1
          ? [pair, ""]
          : [pair.slice(0, at), pair.slice(at + 1)];
      }),
  );

const jsonString = <T extends z.ZodTypeAny>(inner: T) =>
  z
    .string()
    .refine(
      (value) => {
        try {
          JSON.parse(value);
          return true;
        } catch {
          return false;
        }
      },
      { message: "invalid JSON" },
    )
    .transform((value) => JSON.parse(value) as unknown)
    .pipe(inner);

// Schema for an already-parsed value (nested inside object/array/map).
export const compileValue = (type: TypeDesc): z.ZodTypeAny => {
  switch (type.kind) {
    case "enum":
      return z.enum(type.values as [string, ...string[]]);
    case "int":
      return bounds(z.coerce.number().int(), type);
    case "float":
      return bounds(z.coerce.number(), type);
    case "bool":
      return z.boolean();
    case "integer":
      return bounds(z.coerce.number().int(), type);
    case "number":
      return bounds(z.coerce.number(), type);
    case "boolean":
      return z.boolean();
    case "string":
      return type.pattern
        ? z.string().regex(new RegExp(type.pattern))
        : z.string();
    case "kv":
      return z.record(z.string(), z.string());
    case "json":
      return z.any();
    case "array":
      return z.array(compileValue(type.of));
    case "map":
      return z.record(z.string(), compileValue(type.of));
    case "object":
      return type.fields
        ? z.object(
            Object.fromEntries(
              Object.entries(type.fields).map(([key, field]) => [
                key,
                compileValue(field),
              ]),
            ),
          )
        : z.record(z.string(), z.any());
    default:
      return z.any();
  }
};

// Schema for a wire payload, which is always a string.
export const compilePayload = (type: TypeDesc): z.ZodTypeAny => {
  switch (type.kind) {
    case "json":
      return jsonString(z.any());
    case "object":
    case "array":
    case "map":
      return jsonString(compileValue(type));
    case "kv":
      return z.string().transform(parseKv);
    case "bool":
    case "boolean":
      return z
        .enum([
          "true",
          "false",
          "1",
          "0",
          "ON",
          "OFF",
          "ACTIVE",
          "INACTIVE",
        ])
        .transform(
          (v) =>
            v === "true" || v === "1" || v === "ON" || v === "ACTIVE",
        );
    default:
      // enum / integer / number / string all coerce a string directly
      return compileValue(type);
  }
};

interface Describable {
  topic: string;
  type?: TypeDesc;
  payloads: { value: string }[];
}

const cache: Record<string, z.ZodTypeAny> = {};

// The schema for a discovery doc: an explicit type if present, else an
// enum of the advertised payloads, else a free string.
export const schemaFor = (doc: Describable): z.ZodTypeAny => {
  const cached = cache[doc.topic];
  if (cached) return cached;

  const schema = doc.type
    ? compilePayload(doc.type)
    : doc.payloads.length
      ? z.enum(
          doc.payloads.map((p) => p.value) as [string, ...string[]],
        )
      : z.string();

  cache[doc.topic] = schema;
  return schema;
};

export interface Validation {
  ok: boolean;
  value: unknown;
  message?: string;
}

export const validate = (
  doc: Describable,
  raw: string,
): Validation => {
  const result = schemaFor(doc).safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    value: raw,
    message: result.error.issues[0]?.message ?? "invalid payload",
  };
};
