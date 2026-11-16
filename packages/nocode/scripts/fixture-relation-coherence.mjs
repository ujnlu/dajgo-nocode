// Seed records that name both a record and its ancestor must agree on that ancestor.
// This chooses coherent sample data, not a runtime authorization or business rule.
// Repeated relations to the same target are ambiguous (e.g. sender/recipient), so
// they are never inferred to mean one another.
export function reconcileFixtureRelations(entries, fieldsByEntity, validationRules = []) {
  const byEntity = new Map(entries.map(entry => [entry.entity, entry]));
  const relationTarget = field => field?.relationEntity
    ?? (typeof field?.relation === 'string' ? field.relation : field?.relation?.entity);
  const uniqueTargets = fields => {
    const targets = new Map();
    for (const field of fields) {
      const target = relationTarget(field);
      if (!target) continue;
      targets.set(target, targets.has(target) ? null : field.name);
    }
    return targets;
  };
  const uniqueByEntity = new Map([...fieldsByEntity].map(([entity, fields]) => [entity, uniqueTargets(fields)]));
  const unresolved = [];
  let changed = 0;
  for (const entry of entries) {
    const relations = (fieldsByEntity.get(entry.entity) ?? []).filter(field => relationTarget(field));
    const rules = validationRules.filter(rule => rule.entity === entry.entity && rule.effect?.related)
      .map(rule => rule.effect.related);
    // 只有一条关系的实体过去在这里 `continue` —— 理由是「没有第二条可以和它对齐」。
    // 但一条关系照样可以指错:它可以指向一条**根本不存在于种子里**的目标记录,而那种情况
    // 既不被修正也不被报告,整个实体从这个函数眼里消失。单关系走下面的直检,不进求解器。
    if (relations.length < 2 && rules.length === 0) {
      for (const record of entry.records) {
        const field = relations[0];
        if (!field) break;
        const target = byEntity.get(relationTarget(field));
        const pool = target?.records ?? [];
        const authored = record[field.name];
        if (authored !== undefined && pool.some(row => row[target.identityField] === authored)) continue;
        if (!pool.length) {
          // 目标池为空时不许伪造一条目标 —— 那会让一列指向一条不存在的记录,
          // 而页面上它看起来是个正常的链接。
          unresolved.push(`${entry.entity}:${record[entry.identityField]} points at ${relationTarget(field)} but no seed records exist there`);
          continue;
        }
        // Round-robin, not `pool[0]`: a ledger whose every row pointed at the first
        // account read as one customer's ledger, and a `unique` rule over (parent, item)
        // then refused the first ordinary edit with 409.
        record[field.name] = pool[entry.records.indexOf(record) % pool.length][target.identityField];
        changed += 1;
      }
      continue;
    }
    const unique = uniqueByEntity.get(entry.entity) ?? new Map();
    const shared = field => (fieldsByEntity.get(relationTarget(field)) ?? []).filter(
      other => relationTarget(other) && unique.get(relationTarget(other))
        && uniqueByEntity.get(relationTarget(field))?.get(relationTarget(other)) === other.name
        && unique.get(relationTarget(other)) !== field.name,
    );
    const ordered = [...relations].sort((a, b) => shared(b).length - shared(a).length);
    if (!ordered.some(field => shared(field).length) && rules.length === 0) continue;
    // 作者到底配没配过对 —— 这是「写定值是约束」与「写定值是初值」的分界,而它是
    // **实体级**的判断,不是逐条的。
    //
    // 两份判据要的东西看着矛盾:一条 `{account:'C', order:'O1', payment:'P3'}` 孤零零地
    // 不协调时要被 relink;而一条同样不协调的 `{account:'A', order:'OA2', payment:'PB1'}`
    // 混在 8 条**已经协调**的记录里时,一个字都不许改。字段定义完全一样,区别只在数据:
    // 8 条都协调说明作者逐条配过对,那么第 9 条的写定值也是一句陈述;
    // 只有 1 条且不协调,则没有任何「作者配过对」的证据,那就是一个待求解的初值。
    //
    // 阈值取「≥2 条已协调」:1 条协调可能是碰巧(随便选也有可能对),2 条起才是配对的痕迹。
    let coherentAsSeeded = 0;
    for (const record of entry.records) {
      let probeAttempts = 0;
      const coherentAsWritten = (index) => {
        if (index === ordered.length) return true;
        if (++probeAttempts > 1000) return false;
        const field = ordered[index];
        const target = byEntity.get(relationTarget(field));
        const row = target?.records?.find(item => item[target.identityField] === record[field.name]);
        if (!row) return false;
        for (const link of shared(field)) {
          const name = unique.get(relationTarget(link));
          if (row[link.name] !== undefined && record[name] !== undefined
            && row[link.name] !== record[name]) return false;
        }
        return coherentAsWritten(index + 1);
      };
      if (coherentAsWritten(0)) coherentAsSeeded += 1;
    }
    const authorPaired = coherentAsSeeded >= 2;

    for (const record of entry.records) {
      let attempts = 0;
      // What the author (or the generator) wrote binds first; a relation left empty is
      // resolved *against* those facts, never the other way round. It used to be one
      // order for every row: `exception` (optional, empty because Exception is generated
      // after Enrollment in the cycle between them) sorted first for its shared link, took
      // the first Exception row for every record, and dragged `student` along with it —
      // ten enrollments, one student, and a `unique` rule over (student, class) refusing
      // the first ordinary edit with 409. Measured on a Pilates console; the generation
      // trace showed six students cycling until this pass ran.
      const orderedForRecord = [...ordered].sort((a, b) =>
        Number(record[a.name] === undefined) - Number(record[b.name] === undefined));
      const choose = (index, bindings) => {
        if (index === orderedForRecord.length) return bindings;
        if (++attempts > 1000) return null;
        const field = orderedForRecord[index];
        const target = byEntity.get(relationTarget(field));
        const authored = record[field.name];
        if (!target?.records?.length) return null;
        // 作者写定、且在种子里**指得到**的配对是一句陈述,不是一个待优化的初值:
        // `Refund.order = 'O1'` 说的是「这笔退款针对 O1 这一单」。求解器过去为了让别的列
        // 凑齐一个协调的组合会把它换成 `O2` —— 实测 `relinked:124` 里,作者手工配好的 8 条
        // 被打乱成 5/8 不一致,而且改动无声。所以它只在**自由列**上搜:写定的那一列
        // 只剩一个候选,凑不齐就沿着回溯报 unresolved,不回头改作者写的那个字节。
        const pinned = authorPaired && authored !== undefined
          && target.records.some(row => row[target.identityField] === authored);
        // A required relation nobody authored still has to pick a target; rotate by row so
        // the pick spreads over the pool instead of pinning every row to the first record.
        const rotation = authored === undefined ? entry.records.indexOf(record) % target.records.length : 0;
        const rotated = [...target.records.slice(rotation), ...target.records.slice(0, rotation)];
        const candidates = pinned
          ? target.records.filter(row => row[target.identityField] === authored)
          : rotated.sort((a, b) =>
            Number(b[target.identityField] === record[field.name])
            - Number(a[target.identityField] === record[field.name]));
        for (const candidate of candidates) {
          const declared = rules.filter(rule => rule.via === field.name);
          if (declared.some(rule => Object.hasOwn(rule, 'equals') && candidate[rule.field] !== rule.equals)) continue;
          const next = new Map(bindings);
          const facts = [[field.name, candidate[target.identityField]]];
          for (const rule of declared) {
            if (typeof rule.matchesRecord === 'string') facts.push([rule.matchesRecord, candidate[rule.field]]);
          }
          for (const link of shared(field)) {
            if (candidate[link.name] !== undefined) facts.push([unique.get(relationTarget(link)), candidate[link.name]]);
          }
          let conflict = false;
          for (const [name, value] of facts) {
            if (next.has(name) && next.get(name) !== value) { conflict = true; break; }
            next.set(name, value);
          }
          if (!conflict) {
            const answer = choose(index + 1, next);
            if (answer) return answer;
          }
        }
        return null;
      };
      const bindings = choose(0, new Map());
      if (!bindings) {
        unresolved.push(`${entry.entity}:${record[entry.identityField]} has no coherent combination of related seed records`);
        continue;
      }
      for (const [name, value] of bindings) {
        if (record[name] !== value) { record[name] = value; changed += 1; }
      }
    }
  }
  // A declared `unique` over relation columns is a fact about the seed as much as about a
  // write: the generator cycles every relation with the same period, so two rows six
  // apart repeat a (student, class) pair whenever the pools are the same length, and the
  // first edit of either row is refused as a duplicate. Re-pick the last relation in the
  // tuple, rotating through its pool, until the tuple is unique; leave a non-relation
  // column alone (the generator already varies text by identity).
  for (const rule of validationRules) {
    const tuple = Array.isArray(rule?.effect?.unique) ? rule.effect.unique.filter(name => typeof name === 'string') : [];
    const entry = byEntity.get(rule?.entity);
    if (!entry || tuple.length === 0) continue;
    const fields = fieldsByEntity.get(entry.entity) ?? [];
    // Only a tuple with a relation column is this pass's business: a text or pattern
    // column is the generator's (and the review's) to vary, and reporting its repeats
    // here blocked `--apply` on a 月份 column whose review had not run yet.
    if (!tuple.some(name => relationTarget(fields.find(field => field.name === name)))) continue;
    const keyOf = record => tuple.map(name => String(record[name] ?? '')).join('\u0000');
    const seen = new Set();
    for (const record of entry.records) {
      if (!seen.has(keyOf(record))) { seen.add(keyOf(record)); continue; }
      const movable = [...tuple].reverse()
        .map(name => fields.find(field => field.name === name))
        .filter(field => field && relationTarget(field) && byEntity.get(relationTarget(field))?.records?.length);
      let placed = false;
      for (const field of movable) {
        const target = byEntity.get(relationTarget(field));
        const pool = target.records.map(row => row[target.identityField]).filter(value => value !== undefined);
        const at = Math.max(0, pool.indexOf(record[field.name]));
        for (let step = 1; step < pool.length && !placed; step += 1) {
          const candidate = { ...record, [field.name]: pool[(at + step) % pool.length] };
          if (seen.has(keyOf(candidate))) continue;
          record[field.name] = candidate[field.name];
          seen.add(keyOf(record));
          changed += 1;
          placed = true;
        }
        if (placed) break;
      }
      if (!placed) unresolved.push(`${entry.entity}:${record[entry.identityField]} repeats (${tuple.join(', ')}) and no other seed record can take its place`);
    }
  }
  return { changed, unresolved };
}
