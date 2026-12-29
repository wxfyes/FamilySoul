import { addItem, itemsOf, getHusbandOfficialInfo } from './items.js';
import { moveActor, isSameLocation } from './position.js';
import { fulfillPendingInvite } from './admirer.js';

/**
 * 姻亲：说亲、婚配、结亲。
 *
 * 规矩：
 *   ① 婚配不是剧情道具：两个成年未婚男女，同在一城，才谈得上；
 *   ② 说亲要经媒婆、要聘礼，成不成看人家愿不愿意（信任/彩礼）；
 *   ③ 婚后写进 spouse 与 bonds，两家的姻亲关系跟着走。
 */

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const labelOf = (nm, world) => {
  const seg = String(nm || '').split('·')[0];
  if (/府$|州$|县$/.test(seg) && world?.cities?.[seg]) return seg;
  return '临江府';
};

const cityOf = (world, actor) => {
  const byName = labelOf(world.places?.[actor?.location]?.name, world);
  if (byName !== '临江府') return byName;
  // 老宅名没带城（如"裴府"）：按 home 的 id 前缀认城
  const hid = String(actor?.home || '');
  for (const c of Object.keys(world?.cities || {})) {
    const slug = c.replace(/府$|县$|州$/g, '');
    if (hid.startsWith(`${slug}_`)) return c;
  }
  return byName;
};

/** 一城一个媒婆（没有就补） */
export function ensureMatchmaker(world, cityName) {
  const city = String(cityName || '');
  const b = world?.flags?.cityBase?.[city];
  if (!b) return null;
  const slug = city.replace(/府$|县$|州$/g, '');
  const id = `${slug}_matchmaker`;
  if (world.actors?.[id]) return world.actors[id];
  const usedNames = new Set(Object.values(world.actors || {}).map((a) => a && a.name).filter(Boolean));
  let name = '';
  for (let i = 0; i < 20; i += 1) {
    const cand = `${['王', '李', '张', '刘', '陈', '赵', '孙', '周'][Math.floor(Math.random() * 8)]}媒婆`;
    if (!usedNames.has(cand)) { name = cand; break; }
  }
  if (!name) name = `${city}媒婆`;
  world.actors[id] = {
    id, name, role: '媒婆', title: '媒婆', gender: 'female',
    age: 45 + Math.floor(Math.random() * 15),
    home: b.streetId, location: b.streetId, money: 1.5, relations: {},
    origin: 'city_base',
  };
  console.log(`[Marriage] ${city}补了个媒婆：${name}`);
  return world.actors[id];
}

// 核心保护名单：绝对严禁参与民间任何随机拉郎配结亲
export const PROTECTED_FEMALES = new Set([
  'waner', 'yunnia', 'yunniang', 'cuiwanning', 'wanning',
  'yangcaier', 'yangzhenhua', 'yangshenzhi_daughter', 'liuwenxia', 'xiaocui',
]);

/**
 * 是否属于受保护的名门千金、官宦闺秀或王家后宅眷属
 */
export function isProtectedFemale(world, a) {
  if (!a) return false;
  if (PROTECTED_FEMALES.has(a.id) || a.royal || a.id === 'princess_jianing' || a.origin === 'admirer') return true;
  const nm = String(a.name || '');
  if (/沈婉儿|林芸娘|崔婉宁|杨采儿|紫嫣|刘文霞|小翠|萧清欢/.test(nm)) return true;
  if (a.household === true || a.spouse === 'husband') return true;
  if (a.origin === 'preset') return true;
  const roleText = String(a.role || '');
  if (/公主|郡主|太后|皇后|千金|小姐|闺秀|才女|花魁|花魁娘子|行首|如夫人|大娘子|侧室|妾室|掌柜娘子/.test(roleText)) return true;
  return false;
}

/** 这人能说亲吗（民间搭桥） */
export function isMarriageable(world, a) {
  if (!a || a.dead || a.jailed) return false;
  if (a.spouse) return false;
  if (String(a.marital || '') === 'married') return false;
  const age = num(a.age);
  if (age && (age < 16 || age > 45)) return false;
  if (a.id === 'husband') return false;
  if (String(a.id).startsWith('usr_')) return false;

  // 严禁核心千金名门闺秀与后宅内眷参与民间拉郎配
  if (isProtectedFemale(world, a)) return false;

  return true;
}

/**
 * 获取相公后宅权威名分谱系（单一真相源）
 */
export function getHusbandHouseholdRoster(world) {
  const roster = [];
  const marriages = Array.isArray(world?.marriages) ? world.marriages : [];
  const known = new Set();

  // 1. 沈婉儿：正妻大娘子
  if (world?.actors?.waner) {
    roster.push({
      id: 'waner',
      name: world.actors.waner.name || '沈婉儿',
      rank: '正妻·大娘子',
      role: '主母',
      location: world.actors.waner.location || 'husband_room',
    });
    known.add('waner');
  }

  // 2. 林芸娘：二房如夫人
  const yunKey = world?.actors?.yunnia ? 'yunnia' : (world?.actors?.yunniang ? 'yunniang' : null);
  if (yunKey && world.actors[yunKey]) {
    roster.push({
      id: yunKey,
      name: world.actors[yunKey].name || '林芸娘',
      rank: '二房·如夫人',
      role: '掌柜如夫人',
      location: world.actors[yunKey].location || 'backyard',
    });
    known.add(yunKey);
    known.add('yunnia');
    known.add('yunniang');
  }

  // 3. 崔婉宁：明媒纳聘侧室
  const cuiKey = world?.actors?.cuiwanning ? 'cuiwanning' : (world?.actors?.wanning ? 'wanning' : null);
  if (cuiKey && world.actors[cuiKey]) {
    roster.push({
      id: cuiKey,
      name: world.actors[cuiKey].name || '崔婉宁',
      rank: '侧室·名门千金',
      role: '侧室',
      location: world.actors[cuiKey].location || 'backyard',
    });
    known.add(cuiKey);
  }

  // 4. 杨采儿：正室·并嫡平妻
  if (world?.actors?.yangzhenhua && marriages.some((m) => m && (m.who === 'yangzhenhua' || m.id === 'marriage_yangcaier' || m.name === '杨采儿'))) {
    roster.push({
      id: 'yangzhenhua',
      name: world.actors.yangzhenhua.name || '杨采儿',
      rank: '正室·平妻',
      role: '知府千金平妻',
      location: world.actors.yangzhenhua.location || 'wang_mansion__east_room',
    });
    known.add('yangzhenhua');
  }

  // 5. 其余已纳之妾
  for (const m of marriages) {
    if (!m || !m.who || known.has(m.who)) continue;
    const a = world.actors?.[m.who];
    if (!a) continue;
    roster.push({
      id: m.who,
      name: a.name || m.name,
      rank: m.rank || a.role || '如夫人',
      role: a.role || '内眷',
      location: a.location || 'backyard',
    });
    known.add(m.who);
  }

  return roster;
}

/**
 * 相公说亲：成不成看对方意愿与聘礼
 * @returns {{ok:boolean, line:string}}
 */
export function proposeMarriage(world, suitorId, targetId, gift = 2) {
  const suitor = world.actors?.[suitorId];
  const target = world.actors?.[targetId];
  if (!suitor || !target) return { ok: false, line: '（没这个人。）' };
  if (!isMarriageable(world, target)) return { ok: false, line: `（${target.name}不是能说亲的人。）` };
  if (cityOf(world, suitor) !== cityOf(world, target)) return { ok: false, line: `（${target.name}不在本城，说亲得当面。）` };

  const rel = target.relations?.[suitorId] || {};
  const trust = num(rel.trust);
  const giftNum = num(gift);

  // 门第：大户小姐、才女，家里要门当户对——交情与聘礼都得够
  const gentle = /小姐|才女|闺秀|千金/.test(String(target.role || ''));
  if (gentle) {
    const props = (world.assets?.properties || []).filter((x) => x && (String(x.owner || '') === String(suitorId) || String(x.keeper || '') === String(suitorId))).length;
    const fame = Number(world.actors?.[suitorId]?.fame || 0);
    const standing = props >= 1 || fame >= 15;
    if (trust < 40 || giftNum < 20) {
      return { ok: false, line: `（${target.name}家里要门当户对：先与她说得上话（交情${Math.round(trust)}/40），聘礼也不能寒酸（${giftNum.toFixed(0)}/20 两）。）` };
    }
    if (!standing) {
      return { ok: false, line: `（${target.name}的父亲摇了摇头：你家底还薄，先立起一处产业再来提亲。）` };
    }
  }

  const chance = Math.min(0.95, 0.15 + trust / 100 + Math.min(0.4, giftNum / 20));
  const accepted = Math.random() < chance;
  if (!accepted) {
    return { ok: false, line: `（${target.name}低了低头，说这桩事还得再想想。）` };
  }
  // 结亲
  suitor.spouse = target.id;
  target.spouse = suitor.id;
  suitor.marital = 'married';
  target.marital = 'married';
  if (target.home) {
    target.oldHome = target.home;
    target.home = suitor.home || target.home;
    if (suitor.home && world.places?.[suitor.home]) target.location = suitor.home;
  }
  try {
    world.bonds = world.bonds || {};
    world.bonds[suitor.id] = world.bonds[suitor.id] || {};
    world.bonds[target.id] = world.bonds[target.id] || {};
    world.bonds[suitor.id][target.id] = { type: '姻亲', score: 60 };
    world.bonds[target.id][suitor.id] = { type: '姻亲', score: 60 };
  } catch { /* 忽略 */ }
  console.log(`[Marriage] ${suitor.name} 娶了 ${target.name}（聘礼 ${giftNum} 两）`);
  return { ok: true, line: `（媒婆两头跑了几趟，${target.name}点了头。这桩亲事成了。）` };
}

/**
 * 民间自己结亲：每天给几对同城未婚男女搭桥
 * @returns {number} 成了几对
 */
export function dailyMarriages(world) {
  const day = num(world.clock?.day) || 1;
  world.flags = world.flags || {};
  if (num(world.flags.marriageDay) === day) return 0;
  world.flags.marriageDay = day;

  const pool = Object.values(world?.actors || {}).filter((a) => isMarriageable(world, a) && a.household !== true);
  let pairs = 0;
  for (const a of pool) {
    if (pairs >= 3) break;
    if (a.spouse) continue;
    const cands = pool.filter((b) => b.id !== a.id && !b.spouse
      && ((a.gender === 'female') !== (b.gender === 'female'))
      && cityOf(world, b) === cityOf(world, a)
      && Math.abs(num(a.age) - num(b.age)) <= 15);
    if (!cands.length) continue;
    const b = cands[Math.floor(Math.random() * cands.length)];
    a.spouse = b.id;
    b.spouse = a.id;
    a.marital = 'married';
    b.marital = 'married';
    try {
      world.bonds = world.bonds || {};
      world.bonds[a.id] = world.bonds[a.id] || {};
      world.bonds[b.id] = world.bonds[b.id] || {};
      world.bonds[a.id][b.id] = { type: '姻亲', score: 55 };
      world.bonds[b.id][a.id] = { type: '姻亲', score: 55 };
    } catch { /* 忽略 */ }
    console.log(`[Marriage] ${cityOf(world, a)}：${a.name} 与 ${b.name} 结亲`);
    pairs += 1;
  }
  return pairs;
}


const standingOf = (world, actorId) => {
  const props = (world.assets?.properties || []).filter((x) => x && (String(x.owner || '') === String(actorId) || String(x.keeper || '') === String(actorId)));
  const silver = Number(world.assets?.silver) || 0;
  const fame = Number(world.actors?.[actorId]?.fame || 0);
  return { props: props.length, silver, fame, score: props * 3 + silver / 100 + fame / 5 };
};

/**
 * 大户人家主动来联姻：你在这城里站稳了，人家才来问
 * @returns {object|null} 新的提亲
 */
export function maybeOfferAlliance(world, playerId = 'husband', force = false) {
  const day = num(world.clock?.day) || 1;
  world.flags = world.flags || {};
  if (num(world.flags.allianceCheckedDay) === day) return null;
  world.flags.allianceCheckedDay = day;
  if (world.flags.allianceOffer) return world.flags.allianceOffer;

  const player = world.actors?.[playerId];
  if (!player) return null;
  const city = cityOf(world, player);
  const me = standingOf(world, playerId);

  // 自己得先立住：三处产业，或银子上千，或名声在外
  if (!(me.props >= 3 || me.silver >= 1000 || me.fame >= 30)) return null;
  if (!force && Math.random() > 0.45) return null;

  // 只挑"有府邸、有老爷做主"的人家，别把街上独居的才女当成大户提亲
  const girls = Object.values(world?.actors || {}).filter((a) => a && !a.dead
    && /小姐|才女/.test(String(a.role || '')) && isMarriageable(world, a)
    && cityOf(world, a) === city)
    .filter((a) => {
      const h = world.places?.[a.home];
      if (!h?.residence) return false;
      return Object.values(world.actors || {}).some((x) => x && x.role === '老爷' && x.home === a.home);
    });
  if (!girls.length) return null;
  const girl = girls[Math.floor(Math.random() * girls.length)];
  const family = girl.home && world.places?.[girl.home];
  const lord = Object.values(world.actors || {}).find((a) => a && a.home === girl.home && a.role === '老爷');

  world.flags.allianceOffer = {
    girlId: girl.id, girlName: girl.name, familyId: girl.home,
    familyName: family?.name || '某府', lordName: lord?.name || '',
    city, day, status: 'pending',
  };
  console.log(`[Marriage] ${family?.name || ''} 托媒婆来提亲：欲将 ${girl.name} 许给 ${player.name}`);
  return world.flags.allianceOffer;
}

/** 答应联姻：小姐进门做侧室，两家结姻亲 */
export function acceptAlliance(world, playerId = 'husband') {
  const offer = world.flags?.allianceOffer;
  if (!offer || offer.status !== 'pending') return { ok: false, line: '（眼下没有人家来提亲。）' };
  const girl = world.actors?.[offer.girlId];
  const player = world.actors?.[playerId];
  if (!girl || !player) return { ok: false, line: '（这门亲事已经作罢。）' };
  girl.household = true;
  girl.spouse = playerId;
  girl.marital = 'concubine';
  girl.oldHome = girl.home;
  girl.home = player.home || girl.home;
  girl.location = player.home || girl.location;
  player.spouse = player.spouse || girl.id;
  try {
    world.bonds = world.bonds || {};
    world.bonds[playerId] = world.bonds[playerId] || {};
    world.bonds[girl.id] = world.bonds[girl.id] || {};
    world.bonds[playerId][girl.id] = { type: '姻亲', score: 65 };
    world.bonds[girl.id][playerId] = { type: '姻亲', score: 65 };
  } catch { /* 忽略 */ }
  offer.status = 'accepted';
  world.flags.allianceOffer = null;
  console.log(`[Marriage] 联姻成了：${girl.name} 入 ${player.name} 家`);
  return { ok: true, line: `（${offer.familyName}择日送了 ${girl.name} 过门，两家成了姻亲。）` };
}

/** 回绝 */
export function declineAlliance(world) {
  const offer = world.flags?.allianceOffer;
  if (!offer) return { ok: false, line: '（眼下没有人家来提亲。）' };
  world.flags.allianceOffer = null;
  console.log(`[Marriage] 回绝了 ${offer.familyName} 的提亲`);
  return { ok: true, line: `（${offer.familyName}的媒婆悻悻走了。）` };
}

/**
 * 权威通用大乾礼法与婚聘生命周期引擎：
 * 无论迎娶何人（千金、闺秀、才女、医女），依照大明律与大乾礼制全自动推演：
 *   ① 礼法名分定级（正室 / 并嫡平妻 / 侧室 / 如夫人 / 贵妾）；
 *   ② 官押大红婚书生成并自动收归相公随身行囊；
 *   ③ 后宅厢房分配与居住空间自动挂载；
 *   ④ 全方位编织夫妻羁绊与岳家姻亲关系网；
 *   ⑤ 写入天下大事记与后宅权威名册。
 */
export function executeMarriageAlliance(world, {
  wifeId,
  rank = '并嫡平妻',
  dowry = 100,
  day = null,
  chamber = null,
  matchmaker = null,
} = {}) {
  world.marriages = Array.isArray(world.marriages) ? world.marriages : [];
  world.actors = world.actors || {};
  world.places = world.places || {};
  world.bonds = world.bonds || {};
  world.notes = Array.isArray(world.notes) ? world.notes : [];

  const weddingDay = Number(day) || Number(world.clock?.day) || 26;
  const targetKey = String(wifeId || '').trim();

  // 1. 精准解析妻子实体（支持 ID 或姓名模糊匹配）
  let girl = world.actors[targetKey] || Object.values(world.actors).find((a) => a && (a.name === targetKey || a.id === targetKey));
  if (!girl) {
    // 动态保护性补全知名角色
    if (/采儿|yangzhenhua|知府千金/.test(targetKey)) {
      girl = { id: 'yangzhenhua', name: '杨采儿', role: '知府千金', label: '知府千金', gender: 'female', age: 19 };
      world.actors['yangzhenhua'] = girl;
    } else {
      return { ok: false, error: `未在世间寻得此女子（${targetKey}）` };
    }
  }

  const girlId = girl.id;
  const girlName = girl.name;

  // 2. 依据大乾礼法归正名分与等级
  let formalRank = '正室·平妻';
  let formalStatus = '平妻';
  let bondScore = 85;
  let defaultChamber = 'wang_mansion__main_room';
  let defaultChamberName = '临江·提督王府·正房暖阁';

  const rStr = String(rank || '');
  if (/正室|发妻|元配|正房|大娘子/.test(rStr) && !/平妻|两头大/.test(rStr)) {
    formalRank = '正妻·大娘子';
    formalStatus = '正室';
    bondScore = 90;
    defaultChamber = 'wang_mansion__main_room';
    defaultChamberName = '临江·提督王府·正房暖阁';
  } else if (/平妻|两头大|并嫡/.test(rStr)) {
    formalRank = '正室·平妻';
    formalStatus = '平妻';
    bondScore = 85;
    // 礼法铁律：平妻与正妻并嫡（两头大），位列正房，绝不发配偏房东厢！
    defaultChamber = 'wang_mansion__main_room';
    defaultChamberName = '临江·提督王府·正房暖阁';
  } else if (/侧室|二房|如夫人/.test(rStr)) {
    formalRank = girl.origin === 'noble' || /千金|名门/.test(girl.role || '') ? '名门侧室' : '二房如夫人';
    formalStatus = '侧室';
    bondScore = 75;
    defaultChamber = 'wang_mansion__west_room';
    defaultChamberName = '临江·提督王府·西跨院暖阁';
  } else {
    formalRank = '妾室';
    formalStatus = '妾室';
    bondScore = 65;
    defaultChamber = 'wang_mansion__wing';
    defaultChamberName = '临江·提督王府·侧厢居室';
  }

  const husLocNow = world.actors?.husband?.location || '';
  const inCapitalNow = Boolean(
    /^(capital_|palace_)/.test(String(husLocNow))
    || /^(capital_|palace_)/.test(String(girl.location || ''))
    || world.places?.[husLocNow]?.city === '京城'
    || world.places?.[girl.location]?.city === '京城',
  );
  const capitalFallback = formalStatus === '平妻'
    ? (world.places?.capital_mansion__main ? 'capital_mansion__main' : '')
    : (world.places?.capital_mansion__east ? 'capital_mansion__east' : (world.places?.capital_mansion__west ? 'capital_mansion__west' : ''));
  const chosenChamber = chamber || (inCapitalNow && capitalFallback ? capitalFallback : defaultChamber);

  // 3. 权威登册入 world.marriages
  let m = world.marriages.find((x) => x && (x.who === girlId || x.wifeId === girlId || x.id === `marriage_${girlId}`));
  if (!m) {
    m = {
      id: `marriage_${girlId}`,
      who: girlId,
      wifeId: girlId,
      name: girlName,
      wifeName: girlName,
      rank: formalRank,
      status: formalStatus,
      dowry: Number(dowry) || 0,
      day: weddingDay,
      chamber: chosenChamber,
    };
    world.marriages.push(m);
  } else {
    m.who = m.who || girlId;
    m.wifeId = m.wifeId || girlId;
    m.name = m.name || girlName;
    m.wifeName = m.wifeName || girlName;
    m.rank = formalRank;
    m.status = formalStatus;
    m.dowry = Number(dowry) || m.dowry || 0;
    m.day = weddingDay;
    m.chamber = chosenChamber;
  }

  // 4. 确保居住空间物理存在
  if (!world.places[chosenChamber]) {
    world.places[chosenChamber] = {
      id: chosenChamber,
      name: defaultChamberName,
      parent: 'wang_mansion',
      use: 'bedroom',
      access: 'private_family',
      exits: ['wang_mansion', 'wang_mansion__hall'],
      owner: 'husband',
      occupant: girlId,
    };
  }

  // 5. 女方状态确立与入籍王府
  // 铁律：若女方此刻正陪在相公身边说话/温存（withHusbandNow），绝不可在办完婚书的瞬间将她千里瞬移搬走导致相公眼前变空房！
  const wasAlreadyMarried = Boolean(girl.household && girl.spouse === 'husband');
  const withHusbandNow = Boolean(husLocNow && girl.location && isSameLocation(girl.location, husLocNow));
  girl.household = true;
  girl.spouse = 'husband';
  girl.marital = 'married';
  // 既已迎娶入府，自动核销婚前红颜邀约密信红点
  try { fulfillPendingInvite(world, girl, '迎娶入府'); } catch { /* 忽略 */ }
  girl.role = formalRank;
  const rawTitle = String(girl.title || girl.label || girlName);
  girl.title = rawTitle.startsWith(`${formalStatus}·`) ? rawTitle : `${formalStatus}·${rawTitle}`;
  girl.home = chosenChamber.startsWith('capital_mansion') ? 'capital_mansion__main' : 'wang_mansion';
  girl.quarters = chosenChamber;
  if (!withHusbandNow && (!wasAlreadyMarried || !girl.location || !world.places?.[girl.location])) {
    const mv = moveActor(world, girlId, chosenChamber, 'ui', '大婚入府安居');
    if (!mv?.ok) girl.location = chosenChamber;
  }
  girl.residence = { type: 'own', placeId: chosenChamber };
  girl.relations = girl.relations || {};
  girl.relations.husband = {
    trust: Math.max(Number(girl.relations.husband?.trust) || 0, bondScore),
    desire: Math.max(Number(girl.relations.husband?.desire) || 0, Math.round(bondScore * 0.7)),
    lover: true,
    fear: 0,
    grievance: 0,
  };
  girl.intimacy = girl.intimacy || { level: 4, tone: 2, lastAt: Date.now() };

  // 6. 编织夫妻羁绊网络
  world.bonds.husband = world.bonds.husband || {};
  world.bonds[girlId] = world.bonds[girlId] || {};
  world.bonds.husband[girlId] = { type: '夫妻', score: bondScore };
  world.bonds[girlId].husband = { type: '夫妻', score: bondScore };

  // 7. 自动梳理岳家亲族社会网络（父辈翁婿羁绊）
  const parents = [];
  if (girl.father && world.actors[girl.father]) parents.push(world.actors[girl.father]);
  if (girl.mother && world.actors[girl.mother]) parents.push(world.actors[girl.mother]);
  // 智能推导长辈（如杨慎之之于杨采儿，崔文远之于崔婉宁）
  if (parents.length === 0) {
    if (girlId === 'yangzhenhua' && world.actors.yangshenzhi) parents.push(world.actors.yangshenzhi);
    if (/cui/i.test(girlId) && world.actors.cuiwenyuan) parents.push(world.actors.cuiwenyuan);
  }

  for (const p of parents) {
    world.bonds[p.id] = world.bonds[p.id] || {};
    world.bonds.husband[p.id] = { type: '岳婿', score: 75 };
    world.bonds[p.id].husband = { type: '岳婿', score: 75 };
    p.relations = p.relations || {};
    p.relations.husband = p.relations.husband || { trust: 50, desire: 0, fear: 0, grievance: 0 };
    p.relations.husband.trust = Math.max(Number(p.relations.husband.trust) || 0, 80);
  }

  // 8. 官押大红婚书通用自动生成入相公随身行囊（按真实身份分类命名，绝不把皇室公主写成临江知府千金！）
  const isPrincessWife = String(girlId).startsWith('princess_') || Boolean(girl.royal) || /公主|郡主/.test(String(girl.role || girl.title || ''));
  const isYangCaierWife = girlId === 'yangzhenhua' || girlName === '杨采儿';
  const certName = isPrincessWife
    ? `《大乾天子御批·${girlName}公主下嫁并嫡平妻金册婚书》`
    : (isYangCaierWife
      ? `《大乾临江府正三品知府千金${girlName}并嫡平妻婚书》`
      : (formalStatus === '平妻'
        ? `《大乾官押红帖·${girlName}并嫡平妻婚书》`
        : `《大乾临江府衙朱印·${girlName}${formalStatus}婚书》`));

  const existingCert = itemsOf(world, 'husband').find((it) => it && (it.name === certName || String(it.name).includes(`${girlName}`) && String(it.name).includes('婚书')));
  if (!existingCert) {
    addItem(world, {
      name: certName,
      kind: '婚书',
      holder: 'husband',
      note: `朝廷兵部武选司与临江府衙大红官押。两姓联姻，明媒正娶，载明${girlName}正式入籍临江王府为${formalRank}（${formalStatus}），两头并大，琴瑟和鸣，永结秦晋之好，立字为凭。`,
      from: '大乾临江府衙与兵部司堂红押',
      day: weddingDay,
    });
  }

  // 9. 大事记流水落账
  const noteKey = `${girlName}·${formalStatus}`;
  if (!world.notes.some((n) => String(n.text || '').includes(girlName) && String(n.text || '').includes(formalStatus))) {
    const husCaller = (() => {
      try {
        const off = getHusbandOfficialInfo(world);
        if (off?.hasOffice) {
          return off.highestTitle.includes('提督') ? '水陆提督王甯' : (off.highestTitle.includes('总兵') ? '总兵王甯' : `${off.shortCall || '相公'}王甯`);
        }
      } catch (_) {}
      return '相公王甯';
    })();
    world.notes.push({
      day: weddingDay,
      hour: 12,
      text: `${husCaller}明媒正娶${girl.role || ''}${girlName}入府为${formalRank}，出具府衙官押红帖婚书，开席宴请各方官绅，两姓结为秦晋之好！`,
    });
  }

  console.log(`[MarriageEngine] 礼法成亲推演完毕：${girlName} 礼聘为王府【${formalRank}】，婚书入囊，厢房【${chosenChamber}】`);
  // 10. 自动打通娘家血缘与岳家府邸（杜绝“娶完千金却不认识老丈人”）
  try { syncInLawsGraph(world); } catch (e) { console.warn('[InLaws] 自动绑定岳家异常:', e.message); }
  const prettyCert = String(certName || '').startsWith('《') ? certName : `《${certName}》`;
  return {
    ok: true,
    marriage: m,
    girl,
    certName,
    line: `（两府官押齐备，吉日良辰，${girlName}已明媒正娶迎入王府为${formalRank}，${prettyCert}已稳妥存入您的随身行囊！）`,
  };
}

/**
 * 岳家亲族与娘家府邸单一权威构建引擎（幂等可重入）
 *
 * 规则：
 *   1. 为已入府的各位名门妻妾绑定真实父母（father / mother）与「岳婿」双向羁绊，归入王党姻亲自己人；
 *   2. 净化 AI 临时生成的重影假爹（如苏清璃同时存在两个亲爹 npc_92 / npc_93 时，保留唯一正牌京城岳父并立「京城·苏翰林府」）；
 *   3. 未来新娶名门千金/世家女时，若尚无父母则按其家世在所在城自动立府、生成岳父岳母，彻底杜绝“石头缝里蹦出来的千金”。
 */
export function syncInLawsGraph(world) {
  if (!world || !world.actors) return { ok: false, inLaws: [], removedDuplicates: 0 };
  world.places = world.places || {};
  world.bonds = world.bonds || {};
  world.bonds.husband = world.bonds.husband || {};

  const linked = [];
  let removedDuplicates = 0;

  const ensureEstate = (placeId, { name, city = '临江府', owner = '' }) => {
    if (!world.places[placeId]) {
      world.places[placeId] = {
        id: placeId,
        name,
        city,
        use: 'residence',
        access: 'private_family',
        residence: true,
        owner,
        isInLawEstate: true,
        exits: [city === '京城' ? 'capital_street' : 'street'],
      };
    } else {
      if (name && (!world.places[placeId].name || /estate|place_/.test(String(world.places[placeId].name)))) {
        world.places[placeId].name = name;
      }
      if (!world.places[placeId].city) world.places[placeId].city = city;
      world.places[placeId].isInLawEstate = true;
      if (owner && !world.places[placeId].owner) world.places[placeId].owner = owner;
    }
    return placeId;
  };

  const bindParent = (wife, parent, kind, { estateId, estateName, city, roleOverride, minTrust = 78, visitedDefault = true }) => {
    if (!wife || !parent || parent.dead) return;
    if (kind === 'father') wife.father = parent.id;
    else wife.mother = parent.id;

    parent.inLawOf = wife.id;
    parent.inLawWifeName = wife.name;
    parent.inLawKind = kind; // 'father' | 'mother'
    parent.inLawLabel = `${wife.name}之${kind === 'father' ? '父（岳父）' : '母（岳母）'}`;
    if (parent.visitedBySonInLaw === undefined) {
      parent.visitedBySonInLaw = visitedDefault;
    }
    if (roleOverride) parent.role = roleOverride;
    if (city && !parent.city) parent.city = city;
    // 为每位岳父/岳母写入带姓专属别名（如「苏岳父」「陆岳父」），同时清洗独占通用「岳父/岳丈」别名，防止多岳父抢麦
    const pSur = String(parent.name || '').slice(0, 1);
    const cleanedAlias = (Array.isArray(parent.alias) ? parent.alias : [])
      .filter((al) => al && !/^(?:岳父|岳父大人|岳丈|老丈人)$/.test(al));
    const addAliases = kind === 'father'
      ? [`${pSur}岳父`, `${pSur}老大人`, ...(String(parent.role || '').includes('翰林') ? [`${pSur}学士`, `${pSur}翰林`, `${pSur}大人`] : [])]
      : [`${pSur}岳母`, `${pSur}夫人`];
    for (const aa of addAliases) {
      if (aa && !cleanedAlias.includes(aa)) cleanedAlias.push(aa);
    }
    parent.alias = cleanedAlias;

    if (estateId) {
      ensureEstate(estateId, { name: estateName, city: city || parent.city || '临江府', owner: kind === 'father' ? parent.id : (wife.father || parent.id) });
      parent.home = estateId;
      parent.quarters = estateId;
      if (!parent.location || !world.places[parent.location] || /^(street|place_101|济南_)/.test(String(parent.location))) {
        parent.location = estateId;
      }
    }

    // 双向岳婿羁绊 & 信任对齐（亲家自己人）
    world.bonds[parent.id] = world.bonds[parent.id] || {};
    const bondType = kind === 'father' ? '岳婿' : '岳母';
    const prevScore = Number(world.bonds.husband[parent.id]?.score) || 0;
    const score = Math.max(prevScore, minTrust);
    world.bonds.husband[parent.id] = { type: bondType, score };
    world.bonds[parent.id].husband = { type: bondType, score };

    parent.relations = parent.relations || {};
    parent.relations.husband = parent.relations.husband || { trust: minTrust, desire: 0, fear: 0, grievance: 0 };
    parent.relations.husband.trust = Math.max(Number(parent.relations.husband.trust) || 0, minTrust);
    // 站队归属：岳家默认倾向王党亲家阵营
    if (!parent.faction || parent.faction === 'neutral') {
      parent.faction = 'wang';
    }

    linked.push({
      wifeId: wife.id,
      wifeName: wife.name,
      parentId: parent.id,
      parentName: parent.name,
      kind,
      estateId: estateId || parent.home || '',
      estateName: world.places?.[estateId || parent.home]?.name || '',
      trust: parent.relations.husband.trust,
    });
  };

  // 1. 杨采儿 → 户部右侍郎·杨慎之（最铁政治岳父）
  const caier = world.actors.yangzhenhua;
  const yangFather = world.actors.yangshenzhi;
  if (caier && yangFather && !yangFather.dead) {
    bindParent(caier, yangFather, 'father', {
      estateId: 'yang_mansion',
      estateName: world.places?.yang_mansion?.name || '临江·杨府',
      city: yangFather.city || '临江府',
      minTrust: 95,
      visitedDefault: true,
    });
  }

  // 2. 四位皇室公主 → 生母慈宁宫皇太后周氏
  const dowager = world.actors.empress_dowager;
  if (dowager && !dowager.dead) {
    for (const pid of ['princess_jianing', 'princess_anle', 'princess_zhaoyang', 'princess_yongning']) {
      const pr = world.actors[pid];
      if (!pr || pr.dead) continue;
      pr.mother = 'empress_dowager';
    }
  }

  // 3. 京城翰林千金·苏清璃（admirer_suwanqing）：净化重影双爹，立「京城·苏翰林府」与正牌岳父苏怀安 + 岳母苏林氏
  const suQingli = world.actors.admirer_suwanqing;
  if (suQingli && !suQingli.dead && (suQingli.household || suQingli.spouse === 'husband')) {
    // 清理被 AI 临时造出且跑去济南的重影假爹（凡非首选正牌的「苏清璃之父」全部合并清除）
    const suDadCandidates = Object.values(world.actors).filter(
      (a) => a && !a.dead && a.id !== 'husband'
        && (/苏清璃之父/.test(String(a.role || '')) || a.id === 'npc_92' || a.id === 'npc_93' || a.id === 'inlaw_su_father'),
    );
    let suFather = world.actors.inlaw_su_father
      || world.actors.npc_93
      || suDadCandidates.find((a) => a.name === '苏怀安')
      || suDadCandidates[0]
      || null;

    for (const dup of suDadCandidates) {
      if (suFather && dup.id !== suFather.id) {
        delete world.actors[dup.id];
        removedDuplicates += 1;
      }
    }

    ensureEstate('capital_su_mansion', { name: '京城·苏翰林府', city: '京城', owner: suFather?.id || 'inlaw_su_father' });
    if (!suFather) {
      suFather = {
        id: 'inlaw_su_father',
        name: '苏怀安',
        gender: 'male',
        age: 51,
        role: '翰林院学士',
        city: '京城',
        home: 'capital_su_mansion',
        location: 'capital_su_mansion',
        marital: 'married',
        desc: '京城清流翰林院学士，苏清璃亲父，重礼法亦极疼爱女儿，女婿登门敬茶后必成京师清流铁杆助力。',
        schedule: [],
      };
      world.actors.inlaw_su_father = suFather;
    } else {
      suFather.name = '苏怀安';
      suFather.gender = 'male';
      suFather.age = Number(suFather.age) || 51;
      suFather.city = '京城';
      suFather.home = 'capital_su_mansion';
      suFather.location = 'capital_su_mansion';
      suFather.marital = 'married';
      suFather.residence = { type: 'own', placeId: 'capital_su_mansion' };
      suFather.schedule = [
        { at: 7, do: '在书房研读经史典籍', place: 'capital_su_mansion' },
        { at: 12, do: '在京城·苏翰林府中堂用午膳会客', place: 'capital_su_mansion' },
        { at: 18, do: '在苏翰林府正厅品茗待客', place: 'capital_su_mansion' },
      ];
    }

    // 合并旧孤儿「京城·苏宅 (place_101)」及其子房间到唯一正统「京城·苏翰林府 (capital_su_mansion)」，
    // 同时将在苏宅被误召滞留的杨慎之等外地人归位，杜绝重复苏府两头跑空！
    for (const a of Object.values(world.actors)) {
      if (!a || a.dead) continue;
      if (String(a.location || '') === 'place_101' || String(a.location || '').startsWith('place_101__')) {
        if (a.id === suFather.id || a.id === 'inlaw_su_mother') {
          a.location = 'capital_su_mansion';
        } else if (a.id === 'yangshenzhi') {
          a.location = world.places?.yang_mansion ? 'yang_mansion' : 'gov_临江府';
        }
      }
    }
    for (const plKey of Object.keys(world.places)) {
      if (plKey === 'place_101' || plKey.startsWith('place_101__')) {
        delete world.places[plKey];
      }
    }

    bindParent(suQingli, suFather, 'father', {
      estateId: 'capital_su_mansion',
      estateName: '京城·苏翰林府',
      city: '京城',
      roleOverride: '翰林院学士',
      minTrust: 72, // 清流老学究初见微矜持，女婿亲自登门敬茶即升 85+ 彻底归心
      visitedDefault: false,
    });

    let suMother = world.actors.inlaw_su_mother;
    if (!suMother) {
      suMother = {
        id: 'inlaw_su_mother',
        name: '苏林氏',
        gender: 'female',
        age: 48,
        role: '翰林夫人',
        city: '京城',
        home: 'capital_su_mansion',
        location: 'capital_su_mansion',
        spouse: suFather.id,
        marital: 'married',
        desc: '苏清璃之母，温婉贤淑，见女婿是一品太子太保满心欢喜，常在老爷耳边替女婿说好话。',
        schedule: [],
      };
      world.actors.inlaw_su_mother = suMother;
      suFather.spouse = suMother.id;
    }
    bindParent(suQingli, suMother, 'mother', {
      estateId: 'capital_su_mansion',
      estateName: '京城·苏翰林府',
      city: '京城',
      roleOverride: '翰林夫人',
      minTrust: 82,
      visitedDefault: true,
    });
  }

  // 4. 所有同前缀世家小姐（如 临江_gentry_1_小姐 崔婉宁、江陵_gentry_2_小姐 陆若兰）自动绑定亲生老爷与夫人
  const wives = Object.values(world.actors).filter(
    (a) => a && !a.dead && a.gender === 'female' && (a.household || a.spouse === 'husband'),
  );
  for (const wv of wives) {
    const mGentry = /^(.+_gentry_\d+)_小姐$/.exec(String(wv.id || ''));
    if (mGentry) {
      const prefix = mGentry[1];
      const dad = world.actors[`${prefix}_老爷`];
      const mom = world.actors[`${prefix}_夫人`];
      const surname = String(wv.name || '').slice(0, 1) || '名门';
      const cityRaw = String(prefix.split('_')[0] || '临江');
      const cityFull = /府$|州$|县$|京城/.test(cityRaw) ? cityRaw : `${cityRaw}府`;
      const estateId = dad?.home && world.places?.[dad.home] ? dad.home : `${cityRaw}_estate_${prefix.split('_').pop()}`;
      const estateName = `${cityRaw}·${surname}府`;
      if (dad && !dad.dead) {
        bindParent(wv, dad, 'father', {
          estateId,
          estateName,
          city: cityFull,
          roleOverride: `${cityRaw}名门老爷`,
          minTrust: 82,
          visitedDefault: true,
        });
      }
      if (mom && !mom.dead) {
        bindParent(wv, mom, 'mother', {
          estateId,
          estateName,
          city: cityFull,
          roleOverride: `${cityRaw}名门夫人`,
          minTrust: 84,
          visitedDefault: true,
        });
      }
      continue;
    }

    // 5. 通用兜底：未来新娶的世家千金/官宦小姐/才女，若无 father 且并非丫鬟/孤女/皇室/沈婉儿/林芸娘，自动立岳府配岳父
    const skipAuto = ['waner', 'yunnia', 'xiaocui', 'zhanjing', 'npc_5', 'yangzhenhua', 'admirer_suwanqing'].includes(wv.id)
      || String(wv.id || '').startsWith('princess_')
      || /丫鬟|通房|寡妇|花魁|歌姬/.test(String(wv.role || wv.desc || ''));
    if (!skipAuto && !wv.father && /千金|小姐|名门|才女|世家|知府|侍郎|尚书|翰林/.test(String(`${wv.role || ''} ${wv.desc || ''} ${wv.title || ''}`))) {
      const sur = String(wv.name || '').slice(0, 1);
      const city = world.places?.[wv.location]?.city || wv.city || '京城';
      const cityShort = city.replace(/府$|州$|县$/, '');
      const estateId = `inlaw_estate_${wv.id}`;
      const dadId = `inlaw_father_${wv.id}`;
      const estateName = `${cityShort}·${sur}府`;
      ensureEstate(estateId, { name: estateName, city, owner: dadId });
      if (!world.actors[dadId]) {
        world.actors[dadId] = {
          id: dadId,
          name: `${sur}敬修`,
          gender: 'male',
          age: 50,
          role: `${cityShort}名门老爷`,
          city,
          home: estateId,
          location: estateId,
          marital: 'married',
          schedule: [],
        };
      }
      bindParent(wv, world.actors[dadId], 'father', {
        estateId,
        estateName,
        city,
        minTrust: 78,
        visitedDefault: false,
      });
    }
  }

  return { ok: true, inLaws: linked, removedDuplicates };
}

/**
 * 单一权威皇室公主赐婚尚主落户引擎（供对话天道自动触发与管理补录共用，杜绝重复代码）
 * 自动完成：立籍王府正室平妻 + 颁下赐婚圣旨入囊 + 皇家妆奁 2000 两入库
 */
export function grantImperialPrincessMarriage(world, princessIds = [], { grantor = 'emperor' } = {}) {
  if (!world || !Array.isArray(princessIds) || princessIds.length === 0) {
    return { ok: false, married: [], silverAdded: 0 };
  }
  const GRANTOR_META = {
    emperor: {
      titlePrefix: '大乾皇帝钦赐',
      docSuffix: '下嫁驸马圣旨',
      kind: '圣旨',
      from: '紫禁城乾清宫·天子萧景隆御笔朱批',
      opening: '奉天承运皇帝诏曰：太子太保兼江南水陆提督王甯忠勇冠绝、屡建奇功，特将',
      tail: '指婚下嫁为正室平妻，赐白银二千两为皇家妆奁，永结秦晋之好，钦此！',
      shortLabel: '赐婚圣旨',
      actorId: 'emperor',
      actorDesc: '天子萧景隆颁下御笔赐婚圣旨',
    },
    empress: {
      titlePrefix: '大乾中宫皇后懿旨',
      docSuffix: '赐婚驸马金册',
      kind: '懿旨',
      from: '紫禁城坤宁宫·中宫皇后沈知微凤印',
      opening: '中宫皇后沈氏懿旨：太子太保王甯乃国之柱石、深得六宫敬重，本宫主婚做主，特将',
      tail: '赐婚下嫁王府为正室平妻，由内务府拨发皇家妆奁白银二千两，着礼部择吉礼成，钦此！',
      shortLabel: '中宫皇后懿旨',
      actorId: 'empress_shen',
      actorDesc: '中宫皇后沈知微于坤宁宫降下凤印懿旨',
    },
    dowager: {
      titlePrefix: '大乾慈宁宫皇太后懿旨',
      docSuffix: '指婚驸马宝册',
      kind: '懿旨',
      from: '紫禁城慈宁宫·圣母皇太后懿旨宝印',
      opening: '慈宁宫圣母皇太后懿旨：太子太保王甯忠勤可嘉，哀家亲自主婚，特将',
      tail: '指婚下嫁王府为正室平妻，赏赐皇家妆奁白银二千两，永结百年之好！',
      shortLabel: '皇太后懿旨',
      actorId: 'empress_dowager',
      actorDesc: '圣母皇太后于慈宁宫降下宝印懿旨',
    },
  };
  const gMeta = GRANTOR_META[grantor] || GRANTOR_META.emperor;
  const PRINCESS_META = {
    princess_jianing: { id: 'princess_jianing', label: '嘉宁公主', name: '萧清欢' },
    princess_zhaoyang: { id: 'princess_zhaoyang', label: '昭阳长公主', name: '萧明月' },
    princess_yongning: { id: 'princess_yongning', label: '永宁公主', name: '萧念瑶' },
    princess_anle: { id: 'princess_anle', label: '安乐公主', name: '萧晚棠' },
  };
  const chamber = world.places?.capital_mansion__main
    ? 'capital_mansion__main'
    : (world.places?.wang_mansion__main_room ? 'wang_mansion__main_room' : 'husband_room');
  const day = Number(world.clock?.day) || 1;
  const married = [];

  for (const pid of princessIds) {
    const meta = PRINCESS_META[pid];
    const pr = world.actors?.[pid];
    if (!meta || !pr || pr.dead || pr.household) continue;

    const resMarry = executeMarriageAlliance(world, {
      wifeId: pid,
      rank: `皇室金枝·${meta.label}（正室平妻）`,
      chamber,
      dowry: 2000,
      day,
    });
    if (resMarry?.ok) {
      pr.title = `${meta.label}·正室平妻`;
      pr.royal = true;
      const decreeName = `《${gMeta.titlePrefix}·${meta.label}${meta.name}${gMeta.docSuffix}》`;
      if (!itemsOf(world, 'husband').some((it) => it && String(it.name || '').includes(meta.label) && /圣旨|懿旨/.test(String(it.name || '')))) {
        addItem(world, {
          name: decreeName,
          kind: gMeta.kind,
          holder: 'husband',
          note: `${gMeta.opening}${meta.label}${meta.name}${gMeta.tail}`,
          from: gMeta.from,
          day,
        });
      }
      world.assets = world.assets || {};
      world.assets.silver = Math.round(((Number(world.assets.silver) || 0) + 2000) * 100) / 100;
      married.push({ id: pid, label: meta.label, name: meta.name, decreeName });
    }
  }

  if (married.length > 0) {
    world.flags = world.flags || {};
    world.flags.princessBetrothed = true;
  }

  return {
    ok: married.length > 0,
    married,
    silverAdded: married.length * 2000,
    grantor,
    shortLabel: gMeta.shortLabel,
    grantorActorId: gMeta.actorId,
    grantorDesc: gMeta.actorDesc,
  };
}

/**
 * 权威落地：明媒正娶正三品知府千金杨采儿入府为并嫡平妻（两头大）
 * （由通用大乾礼法引擎 executeMarriageAlliance 权威驱动，彻底废除个案特判）
 */
export function marryYangCaier(world, { dowry = 600, day = null } = {}) {
  return executeMarriageAlliance(world, {
    wifeId: 'yangzhenhua',
    rank: '正室·平妻',
    dowry,
    day,
    chamber: 'wang_mansion__main_room',
  });
}

/**
 * 权威通用大乾礼法与官准和离引擎（executeDivorce）：
 * 彻底解除女眷与旧夫的封建婚约束缚，官府准批放妻立案：
 *   ① 解除与旧夫的夫妻契约（清空双方 spouse 与夫妻羁绊）；
 *   ② 核发《大乾临江府衙朱批·官准放妻和离文书》，随身行囊立案备查；
 *   ③ 女眷身份正名为自由身清白娘子（自立女东家/自立娘子），心结与负罪感彻底消除；
 *   ④ 提升对相公的感激与依恋（信赖+25，依恋+25），相公今后可堂堂正正迎纳入门；
 *   ⑤ 写入天下大事记与永久不朽记忆（permanent: true）。
 */
export function executeDivorce(world, targetActorIdOrName, {
  reason = '情义难谐，官断和离，各生欢喜',
  mediator = '提督相公',
  day = null,
} = {}) {
  world.actors = world.actors || {};
  world.bonds = world.bonds || {};
  world.notes = Array.isArray(world.notes) ? world.notes : [];
  world.memories = Array.isArray(world.memories) ? world.memories : [];

  const divorceDay = Number(day) || Number(world.clock?.day) || 26;
  const targetKey = String(targetActorIdOrName || '').trim();

  // 1. 精准解析女方实体（支持 ID 或模糊匹配）
  let girl = world.actors[targetKey] || Object.values(world.actors).find((a) => a && (a.name === targetKey || a.id === targetKey));
  if (!girl) {
    if (/静儿|战静|随娘子/.test(targetKey)) girl = world.actors.zhanjing;
    else if (/如烟|柳如烟|采云|杨采云|翟老板娘/.test(targetKey)) girl = world.actors.yangcaiyun;
    else if (/紫嫣|刘文霞|文霞|于家酒肆/.test(targetKey)) girl = world.actors.liuwenxia;
  }
  if (!girl) {
    return { ok: false, error: `世间查无此女眷（${targetKey}）` };
  }

  const girlId = girl.id;
  const girlName = girl.name;

  // 2. 查找旧夫实体
  const exSpouseId = girl.spouse || girl.spouseId;
  let exSpouse = exSpouseId ? world.actors[exSpouseId] : null;
  if (!exSpouse) {
    if (girlId === 'zhanjing') exSpouse = world.actors.npc_4 || Object.values(world.actors).find((a) => a && a.name === '随科');
    else if (girlId === 'yangcaiyun') exSpouse = world.actors.npc_3 || Object.values(world.actors).find((a) => a && a.name === '翟勋柱');
    else if (girlId === 'liuwenxia') exSpouse = world.actors.npc_2 || Object.values(world.actors).find((a) => a && a.name === '于子归');
  }

  const exSpouseName = exSpouse?.name || (exSpouseId ? '旧夫' : '前夫');

  // 3. 彻底解除夫妻契约与名分
  girl.spouse = null;
  girl.spouseId = null;
  girl.spouseName = null;
  girl.marital = 'divorced';
  girl.maritalText = '和离自立 · 自由身';
  girl.divorced = true;
  girl.divorcedFrom = exSpouse?.id || exSpouseId || null;
  girl.divorceDay = divorceDay;

  // 4. 重塑自立清白身份名号
  if (girlId === 'zhanjing' || /静儿/.test(girlName)) {
    girl.role = '自立娘子';
    girl.title = '清白自立·静儿';
    girl.duty = '操持家务·心系相公';
  } else if (girlId === 'yangcaiyun' || /如烟/.test(girlName)) {
    girl.role = '货栈女东家';
    girl.title = '货栈女掌柜·柳如烟';
    girl.duty = '执掌货栈·自主经商';
  } else if (girlId === 'liuwenxia' || /紫嫣/.test(girlName)) {
    girl.role = '酒肆女东家';
    girl.title = '城南酒肆掌柜·紫嫣';
    girl.duty = '掌管酒肆·自立门庭';
  } else {
    girl.role = '自立娘子';
    girl.title = `自立娘子·${girlName}`;
  }

  // 5. 旧夫断绝关系
  if (exSpouse) {
    exSpouse.spouse = null;
    exSpouse.spouseId = null;
    exSpouse.spouseName = null;
    exSpouse.marital = 'single';
    exSpouse.maritalText = '离异·鳏居';
  }

  // 6. 解除夫妻羁绊网络
  try {
    if (world.bonds && exSpouse?.id) {
      if (world.bonds[girlId]?.[exSpouse.id]) {
        world.bonds[girlId][exSpouse.id] = { type: '断绝和离', score: 0 };
      }
      if (world.bonds[exSpouse.id]?.[girlId]) {
        world.bonds[exSpouse.id][girlId] = { type: '断绝和离', score: 0 };
      }
    }
    // 增加女方与相公的恩情依恋羁绊
    world.bonds.husband = world.bonds.husband || {};
    world.bonds[girlId] = world.bonds[girlId] || {};
    world.bonds.husband[girlId] = { type: '相知红颜', score: 88 };
    world.bonds[girlId].husband = { type: '相知红颜', score: 88 };
  } catch { /* 忽略 */ }

  // 7. 女方心境与好感大幅提升（脱离苦海、感恩相公）
  girl.relations = girl.relations || {};
  girl.relations.husband = girl.relations.husband || { trust: 50, desire: 30, fear: 0, grievance: 0 };
  girl.relations.husband.trust = Math.min(100, Math.max(Number(girl.relations.husband.trust) || 0, 75) + 20);
  girl.relations.husband.desire = Math.min(100, Math.max(Number(girl.relations.husband.desire) || 0, 60) + 20);
  girl.relations.husband.fear = 0;
  girl.relations.husband.grievance = 0;
  girl.relations.husband.lover = true;

  // 8. 官府朱批核发《官准放妻和离文书》并收归相公与女方随身行囊
  const certName = `《大乾临江府衙朱批·${girlName}放妻和离文书》`;
  const existingCert = itemsOf(world, 'husband').find((it) => it && (it.name === certName || String(it.name).includes(girlName) && String(it.name).includes('和离')));
  if (!existingCert) {
    addItem(world, {
      name: certName,
      kind: '和离书',
      holder: 'husband',
      note: `两淮水陆提督军门与临江府衙大红官印朱批。民妇${girlName}与${exSpouseName}两不相谐，查勘属实，官断和离。自此一别两宽，各生欢喜，女方改嫁婚娶由其自主，夫家亲族绝不得纠缠侵扰，违者严惩不贷。立此放妻书为照。`,
      from: '临江府衙与提督军门明断',
      day: divorceDay,
    });
  }

  // 9. 写入永久不朽记忆与天下大事记
  const memText = `【官断和离·重获自由】：在相公主持官府明断下，${girlName}已与${exSpouseName}正式官准和离，领取《${certName}》，脱离夫家羁绊，恢复自由身自立门户，从此对相公倾心依附、再无后顾之忧！`;
  world.memories.push({
    id: `divorce_${girlId}_${Date.now()}`,
    actorId: girlId,
    targetId: 'husband',
    day: divorceDay,
    text: memText,
    type: 'life_milestone',
    permanent: true,
  });

  world.notes.push({
    day: divorceDay,
    hour: 14,
    text: `相公主持府衙官司明断，批落朱印，准予${girlName}与${exSpouseName}正式和离，颁发《${certName}》，立案两宽！`,
  });

  console.log(`[MarriageEngine] 和离大典落案完毕：${girlName} 与 ${exSpouseName} 和离，文书入囊，恢复自由身！`);
  return {
    ok: true,
    girl,
    exSpouse,
    certName,
    message: `${girlName} 已正式官断和离，领取《${certName}》，重获清白自由身！`,
  };
}
