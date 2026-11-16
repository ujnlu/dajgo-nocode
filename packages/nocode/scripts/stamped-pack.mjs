// 这个包不是一个领域，是一份章节目录。
//
// `tob/smart-eldercare-platform` 的 78 个实体里有 69 个叫 `Capability311`…`Capability3911`，
// 标签是 PRD 的 §3 小节标题（机构管理、床位管理、护理首页、报表功能、超融合一体机），字段是同
// 一套模板盖了 69 遍：`<标题>名称`、`<标题>编号`、从需求文本里捡的两三个名词、生效日期、
// 责任人、业务状态、`<标题>说明`、所属机构。这些字段标签会印在每张表单和每一列上。
//
// 一份养老 PRD 的 brief 匹配到它，覆盖率 77%——高得足以让 `scaffold` 直接建，而建出来的会是
// 69 张几乎一样的表。那次运行选了 `derive` 自己写领域，产物好得多，但那是运气不是提示。
//
// 签名取三件套同时命中（`名称`+`编号`+`说明`，都以实体自己的标签开头）：`客户名称` 这种正常
// 中文字段不会因为一条就被判死。语料标定：416 个包里只有这一个命中，69/78；其余 415 个包 0 条。
// 所以这不是一条会到处响的规则，它只在这一个包上响，而它就是为这一个包写的。
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const STAMPED_SHARE_FLOOR = 1 / 3;

/** 这个实体的字段标签是不是从它自己的标签盖出来的。 */
export function entityIsStamped(entity) {
  const label = String(entity?.label ?? '').trim();
  if (!label) return false;
  const labels = new Set((entity?.fields ?? []).map(field => String(field?.label ?? '').trim()));
  return labels.has(`${label}名称`) && labels.has(`${label}编号`) && labels.has(`${label}说明`);
}

export function stampedEntities(definition) {
  const app = definition?.app ?? definition ?? {};
  const entities = Array.isArray(app.entities) ? app.entities : [];
  const stamped = entities.filter(entityIsStamped);
  return { total: entities.length, stamped: stamped.map(entity => entity.label ?? entity.name) };
}

/**
 * `{ pack, stamped, total, examples }`，当解析到的包有三分之一以上的实体是盖章出来的；
 * 其余情况返回 null。门槛不是「有一条」：一个真的把配置写成记录的包可以合法地有一两条。
 */
export async function stampedPackNote(root, { packsDir } = {}) {
  const brief = await readFile(path.join(root, 'forge/brief.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  // forge 写的 brief.json 把所选包放在 `domain.selectedPacks`。这里原来只读 `packs` /
  // `domain.packs`，两个键都不存在，于是这道门在它唯一要拦的那个包上从没响过：brief
  // 不出声、scaffold 直接建。实测 2026-09-07 一份医养请求两次 scaffold 都过了门。
  const pack = (brief?.domain?.selectedPacks ?? brief?.packs ?? brief?.domain?.packs ?? [])[0];
  if (typeof pack !== 'string' || pack === '') return null;
  const base = packsDir ?? await import('./lib/assets.mjs')
    .then(assets => assets.assetPaths())
    .then(paths => paths.packs)
    .catch(() => null);
  if (!base) return null;
  const definition = await readFile(path.join(base, pack, 'app-definition.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  if (!definition) return null;
  const { total, stamped } = stampedEntities(definition);
  if (total === 0 || stamped.length / total < STAMPED_SHARE_FLOOR) return null;
  return {
    pack,
    stamped: stamped.length,
    total,
    examples: stamped.slice(0, 8),
    detail: `${stamped.length}/${total} 个实体的字段是从它们自己的标签盖出来的（\`<标签>名称\`、`
      + '`<标签>编号`、`<标签>说明`），也就是说这个包记的是需求文档的章节，不是这门生意的记录。',
    why: '这些标签会印在每张表单标题、每个列头和每个关系单元格上，而覆盖率算的是词的命中率，'
      + '所以它照样很高。按这个包 scaffold 出来的产品，会是一叠字段几乎相同、名字是菜单名的表。',
    decide: '照这份请求自己写领域（`nocode derive`，先读 references/derive-payload.md），'
      + '把这个包当成一份词表而不是一个模型。真的要用它，就只用它那几个不是盖章出来的实体。',
  };
}
