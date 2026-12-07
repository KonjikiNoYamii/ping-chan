import { Target } from "../types/target.types";

const targets: Target[] = [];
let nextId = 1;

export const store = {
  getAll(): Target[] {
    return targets;
  },
  getById(id: number): Target | null {
    return targets.find((t) => t.id === id) || null;
  },
  findByNormalizedUrl(normalizedUrl: string): Target | null {
    return targets.find((t) => t.url === normalizedUrl) || null;
  },
  create(data: { name: string; url: string }): Target | null {
    const newTarget: Target = {
      id: nextId++,
      name: data.name,
      url: data.url,
      createdAt: new Date().toISOString(),
      lastCheck: null,
    };
    targets.push(newTarget);
    return newTarget;
  },
  remove(id: number): boolean {
    const index = targets.findIndex((t) => t.id === id);
    if (index === -1) return false;
    targets.splice(index, 1);
    return true;
  },
};