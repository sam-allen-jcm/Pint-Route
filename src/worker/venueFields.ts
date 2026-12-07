// Per-field admin edits (venues.edited_fields, e.g. ",name,town,"). An edited field is never
// overwritten by an FSA re-import or a Google check; everything else keeps updating.

export const EDITABLE_FIELDS = ["name", "kind", "address", "town", "locality", "postcode", "location", "status"] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

/** SQL: true when `field` has been edited by an admin. */
export const isEdited = (field: EditableField, table = "venues") =>
  `instr(COALESCE(${table}.edited_fields, ''), ',${field},') > 0`;

/** SQL expression for edited_fields with these fields added (for UPDATE … SET edited_fields = …). */
export function addEdited(fields: EditableField[]): string {
  let expr = "COALESCE(NULLIF(edited_fields, ''), ',')";
  for (const f of fields) {
    expr = `CASE WHEN instr(${expr}, ',${f},') > 0 THEN ${expr} ELSE ${expr} || '${f},' END`;
  }
  return expr;
}

export function parseEdited(col: string | null): EditableField[] {
  return (col ?? "").split(",").filter((f): f is EditableField => (EDITABLE_FIELDS as readonly string[]).includes(f));
}

export function editedColumn(fields: Iterable<EditableField>): string | null {
  const list = EDITABLE_FIELDS.filter((f) => new Set(fields).has(f));
  return list.length ? `,${list.join(",")},` : null;
}
