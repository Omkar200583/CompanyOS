/**
 * Navigation helpers shared by the five application layouts. Each layout owns
 * its nav configuration; these utilities only flatten/derive from it.
 */

/** Flatten a nav tree of sections into [{ label, path, icon, badge }] entries. */
export function flattenNav(sections) {
  return sections.flatMap((s) => s.items || []);
}

/**
 * Derive breadcrumb trail for the current pathname from a layout's nav tree:
 * [Application, Section, Page]. Falls back to just the application label.
 */
export function crumbsFor(sections, pathname, appLabel) {
  const trail = [appLabel];
  for (const s of sections) {
    for (const item of s.items || []) {
      const [path, label] = item;
      if (path && pathname === path) {
        if (s.label) trail.push(s.label);
        trail.push(label);
        return trail;
      }
    }
  }
  // Parent section match for detail routes (e.g. /user/requests/:id)
  const base = '/' + pathname.split('/')[1];
  for (const s of sections) {
    for (const item of s.items || []) {
      const [path] = item;
      if (path && pathname.startsWith(path + '/')) {
        if (s.label) trail.push(s.label);
        trail.push(item[1]);
        return trail;
      }
      if (path && path.startsWith(base)) {
        // fall back to the section the app lands on
      }
    }
  }
  return trail;
}

/** Filter helper for searchable tables: case-insensitive substring match. */
export function matchesQuery(row, query, fields) {
  if (!query) return true;
  const q = String(query).toLowerCase();
  return fields.some((f) => String(row[f] ?? '').toLowerCase().includes(q));
}
