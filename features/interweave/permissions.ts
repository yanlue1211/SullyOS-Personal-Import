import { buildRelationshipContext } from "./context";
import { readerCharIds, type State, type Field } from "./model";
const cache = new WeakMap<State, Map<string, string[]>>();
/** Ask the same pure resolver used by previews/requests, with a synthetic value.
 * Nothing is saved or sent; this includes parent gates and default detail filtering. */
export function fieldReaders(
  state: State,
  networkId: string,
  recordId: string,
  field: Field,
): string[] {
  const key = JSON.stringify([networkId, recordId, field]);
  let entries = cache.get(state);
  if (!entries) {
    entries = new Map();
    cache.set(state, entries);
  }
  const cached = entries.get(key);
  if (cached) return cached;
  const source = state.networks.find((n) => n.id === networkId);
  if (!source) return [];
  // Restrict the local probe to this network; unrelated archives are never copied.
  const probe: State = JSON.parse(
    JSON.stringify({
      ...state,
      networks: [source],
      people: state.people.filter((p) => source.personIds.includes(p.id)),
    }),
  );
  const n = probe.networks[0];
  const pair = n.pairs.find((p) => p.id === recordId),
    entity = n.entities.find((e) => e.id === recordId);
  const marker = "__iw_permission_probe_7b501__";
  if (pair) pair.fields[field] = marker;
  else if (entity) {
    if (entity.override && !Object.hasOwn(entity.fields, field)) {
      const base = n.pairs.find(
        (p) =>
          (p.a === entity.a.personId && p.b === entity.b.personId) ||
          (p.b === entity.a.personId && p.a === entity.b.personId),
      );
      if (!base) return [];
      const flipped =
        entity.a.personId !== base.a
          ? (
              {
                aToB: "bToA",
                bToA: "aToB",
                aCallsB: "bCallsA",
                bCallsA: "aCallsB",
              } as Partial<Record<Field, Field>>
            )[field] || field
          : field;
      base.fields[flipped] = marker;
    } else entity.fields[field] = marker;
  } else return [];
  const readers = readerCharIds(probe).filter((id) =>
    buildRelationshipContext(probe, id, { networkIds: [networkId] }).includes(
      marker,
    ),
  );
  entries.set(key, readers);
  return readers;
}
export function permissionLabel(
  readers: string[],
  all: string[],
  participants: string[],
): string {
  if (!readers.length) return "仅 User 可见";
  const equal = (a: string[], b: string[]) =>
    a.length === new Set(b).size && a.every((id) => b.includes(id));
  if (equal(readers, all)) return "全员可知";
  if (equal(readers, participants)) return "双方可知";
  return "指定角色";
}
