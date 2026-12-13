/**
 * Looks up a key supplied by a map or a user. Unlike plain indexing, this finds nothing for keys
 * such as "constructor" that every object inherits.
 */
export function ownValue<T>(record: Readonly<Record<string, T>> | undefined, key: string) {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}
