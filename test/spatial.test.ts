import { describe, expect, it } from 'vitest';
import graph from '../public/spatial/graph-data.json';
import features from '../public/spatial/features.json';

// Spatial Architecture: features.json is hand written, graph-data.json comes from the code.
// A renamed tool or table must not silently drop off the map.
const merge = (id: string) => Object.entries(features.merge).find(([prefix]) => id.startsWith(prefix))?.[1] ?? id;
const nodes = new Set(graph.nodes.map((n) => merge(n.id)).filter((id) => !features.hide.includes(id)));

describe('spatial feature map', () => {
  it('every part a feature names exists in the graph', () => {
    const missing = features.steps.flatMap((s) => s.subs.flatMap((u) => u.use.filter((id) => !nodes.has(id)).map((id) => `${u.name}: ${id}`)));
    expect(missing).toEqual([]);
  });
  it('every node has a short label and no label is left over', () => {
    expect([...nodes].filter((id) => !(id in features.labels))).toEqual([]);
    expect(Object.keys(features.labels).filter((id) => !nodes.has(id))).toEqual([]);
  });
  it('every node type has a layer', () => {
    const types = new Set(features.layers.flatMap((l) => l.types));
    expect(graph.nodes.filter((n) => !types.has(n.type)).map((n) => n.id)).toEqual([]);
  });
});
