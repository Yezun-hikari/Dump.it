import type { Entity, EntityMap, EntityType, ID, Store } from '../types.ts';

const INDEXED = ['project_id', 'parent_id', 'task_id'] as const;

const matches = (row: object, where: object) =>
  Object.entries(where).every(([key, value]) => (row as Record<string, unknown>)[key] === value);

/** In-memory Store. Rows are replaced, never mutated, so references can be compared to detect changes. */
export class MemoryStore implements Store {
  private rows = new Map<EntityType, Map<ID, Entity>>();
  private index = new Map<string, Set<ID>>();
  private onChange: ((type: EntityType, id: ID) => void) | undefined;

  constructor(onChange?: (type: EntityType, id: ID) => void) {
    this.onChange = onChange;
  }

  get<T extends EntityType>(type: T, id: ID): EntityMap[T] | undefined {
    return this.rows.get(type)?.get(id) as EntityMap[T] | undefined;
  }

  list<T extends EntityType>(type: T, where: Partial<EntityMap[T]>): EntityMap[T][] {
    const rows = this.rows.get(type);
    if (!rows) return [];
    let candidates: Iterable<Entity> = rows.values();
    let best = Infinity;
    for (const field of INDEXED) {
      const value = (where as Record<string, unknown>)[field];
      if (typeof value !== 'string') continue;
      const ids = this.index.get(`${type}/${field}/${value}`);
      if (!ids) return [];
      if (ids.size < best) {
        best = ids.size;
        candidates = [...ids].map((id) => rows.get(id)!);
      }
    }
    return [...candidates].filter((row) => matches(row, where)) as EntityMap[T][];
  }

  put<T extends EntityType>(type: T, entity: EntityMap[T]): void {
    let rows = this.rows.get(type);
    if (!rows) this.rows.set(type, (rows = new Map()));
    const old = rows.get(entity.id);
    if (old) this.unindex(type, old);
    rows.set(entity.id, entity);
    for (const key of this.keys(type, entity)) {
      const ids = this.index.get(key);
      if (ids) ids.add(entity.id);
      else this.index.set(key, new Set([entity.id]));
    }
    this.onChange?.(type, entity.id);
  }

  remove(type: EntityType, id: ID): void {
    const old = this.get(type, id);
    if (!old) return;
    this.unindex(type, old);
    this.rows.get(type)!.delete(id);
    this.onChange?.(type, id);
  }

  private keys(type: EntityType, row: Entity): string[] {
    return INDEXED.flatMap((field) => {
      const value = (row as unknown as Record<string, unknown>)[field];
      return typeof value === 'string' ? [`${type}/${field}/${value}`] : [];
    });
  }

  private unindex(type: EntityType, row: Entity) {
    for (const key of this.keys(type, row)) {
      const ids = this.index.get(key)!;
      ids.delete(row.id);
      if (!ids.size) this.index.delete(key);
    }
  }
}

/** Collects writes on top of a store, so a command that fails half-way leaves the store untouched. */
export class Overlay implements Store {
  private changes = new Map<EntityType, Map<ID, Entity | null>>();
  private base: Store;

  constructor(base: Store) {
    this.base = base;
  }

  get<T extends EntityType>(type: T, id: ID): EntityMap[T] | undefined {
    const changed = this.changes.get(type)?.get(id);
    return changed === undefined ? this.base.get(type, id) : ((changed ?? undefined) as EntityMap[T] | undefined);
  }

  list<T extends EntityType>(type: T, where: Partial<EntityMap[T]>): EntityMap[T][] {
    const rows = this.base.list(type, where);
    const changed = this.changes.get(type);
    if (!changed) return rows;
    const extra = [...changed.values()].filter((row) => row !== null && matches(row, where)) as EntityMap[T][];
    return [...rows.filter((row) => !changed.has(row.id)), ...extra];
  }

  put<T extends EntityType>(type: T, entity: EntityMap[T]): void {
    this.write(type, entity.id, entity);
  }

  remove(type: EntityType, id: ID): void {
    this.write(type, id, null);
  }

  commit(): void {
    for (const [type, rows] of this.changes)
      for (const [id, row] of rows) {
        if (row) this.base.put(type, row as never);
        else if (this.base.get(type, id)) this.base.remove(type, id);
      }
  }

  private write(type: EntityType, id: ID, row: Entity | null) {
    let rows = this.changes.get(type);
    if (!rows) this.changes.set(type, (rows = new Map()));
    rows.set(id, row);
  }
}
