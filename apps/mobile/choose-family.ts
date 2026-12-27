// Pass only a fresh, authorized /me response. A preference is never authority.
export function chooseFamily<T extends { id: string; deleting?: number }>(
  families: T[],
  previous: string | null,
) {
  const active = families.filter((f) => !f.deleting);
  return active.length === 1 ? active[0] : active.find((f) => f.id === previous);
}
