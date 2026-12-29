/**
 * 位置：全世界只有这里能改人的所在地。
 *
 * 为什么要有这一层：
 *   以前时钟、场景同步、自愈、命令各写各的，玩家会莫名其妙被搬走。
 *   现在所有移动都走 moveActor()，它只认两种理由：
 *     - 'ui'    ：玩家自己在界面上点的（他要去哪儿/叫人过来）
 *     - 'world' ：世界自己在动（作息、自愈、差事）
 *   真人登着的角色（humanBound）只接受 'ui'，其它一律拒绝。
 */

import { isInnerRoom, isChamberRoom } from './privacy.js';
import { isHumanOnline } from './presence.js';

export const MOVE_REASONS = new Set(['ui', 'world']);
// 统一召唤/奉召语义规则（寝室准入、离线代理召唤、刚请走召回、下人听宣共享同一份规则定义）
const SUMMON_NOTE_RE = /特召|叫到跟前|相公召见|相公宣召|全员宣召|界面召唤|提审|安置居所|恩旨|分房|安歇|听召|召唤|奉召|传唤|叫来|召来|带上来|随相公|厅上候令|听命往某处|都到议事厅/;

function humanBoundSet(world) {
  const s = new Set();
  if (Array.isArray(world?.flags?.humanActors)) for (const id of world.flags.humanActors) s.add(String(id));
  for (const [id, a] of Object.entries(world?.actors || {})) if (a?.humanBound) s.add(id);
  return s;
}

export function isHumanBound(world, actorId) {
  if (actorId === 'husband') return true;
  return humanBoundSet(world).has(String(actorId));
}

/**
 * 夜半自愈：王宅内眷若被错误挪到府外（差事/旧 bug），半夜先请回各自房中。
 * 只动"不在王宅任何内室、且相公不在身边"的人；白天不干预。
 */
const INNER_FAMILY_HOMES = [
  { id: 'waner', home: 'husband_room' },
  { id: 'yunnia', home: 'wang_mansion_west' },
  { name: '崔婉宁', home: 'wang_mansion_east' },
];

export function healInnerFamilyAtNight(world) {
  const hour = Number(world?.clock?.hour);
  if (!Number.isFinite(hour)) return [];
  if (!(hour >= 20 || hour < 6)) return [];
  const hus = world?.actors?.husband;
  const moved = [];
  for (const rule of INNER_FAMILY_HOMES) {
    const a = rule.id
      ? world?.actors?.[rule.id]
      : Object.values(world?.actors || {}).find((x) => x && !x.dead && x.name === rule.name);
    if (!a || a.dead || !world.places?.[rule.home]) continue;
    const loc = String(a.location || '');
    if (loc === rule.home) continue;
    // 已在王宅任一内室（正房/东厢/西厢/暖阁/后院）就算安稳在家，不强行搬
    if (loc.startsWith('wang_mansion_') || loc === 'husband_room' || loc === 'backyard' || loc === 'tea_house') continue;
    // 相公就在身边陪着，不拆散
    if (hus && a.location === hus.location) continue;
    const from = a.location;
    const r = moveActor(world, a.id, rule.home, 'world', '夜半归位');
    if (r?.ok) moved.push({ id: a.id, name: a.name, from, to: rule.home });
  }
  return moved;
}

export function moveActor(world, actorId, placeId, reason = 'world', note = '') {
  if (!MOVE_REASONS.has(reason)) return { ok: false, error: '未知的移动理由' };
  const a = world?.actors?.[actorId];
  if (!a || a.dead) return { ok: false, error: '没有这个人' };
  if (!placeId || !world.places?.[placeId]) return { ok: false, error: '没有这个地点' };

  // 最高军规铁律：相公（husband）乃天命第一男主角，任何后台世界逻辑 ('world') 绝对严禁搬动相公，只能由用户在界面显式操作 ('ui')！
  if (actorId === 'husband' && reason !== 'ui') {
    return { ok: false, error: '相公真人角色绝不接受世界自动位移' };
  }

  // 天子与深宫后妃/皇室宗亲驻跸守护：无南巡/亲征/特召理由，严禁后台作息把京城皇室搬出京城去外省地方
  const isSummonNote = SUMMON_NOTE_RE.test(String(note || ''));
  const isImperialOuting = /南巡|亲征|微服|出宫|驾临/.test(String(note || ''));
  if (actorId === 'emperor' && reason === 'world' && !String(placeId).startsWith('palace_') && !isImperialOuting && !isSummonNote) {
    return { ok: false, error: '天子非奉南巡或特召不得离宫赴地方县衙' };
  }
  const isPalaceRoyal = !a.household && (
    /^(empress_|consort_|princess_|prince_|eunuch_|maid_)/.test(String(actorId))
    || Boolean(a.royal)
  );
  if (isPalaceRoyal && reason === 'world' && !isSummonNote && !isImperialOuting) {
    const destPlCheck = world.places[placeId];
    const destIsCapital = String(placeId).startsWith('palace_')
      || String(placeId).startsWith('capital_')
      || destPlCheck?.city === '京城'
      || /紫禁城|京城|京师/.test(String(destPlCheck?.name || ''));
    if (!destIsCapital) {
      return { ok: false, error: '深宫皇室与内廷人员无特召不得跨城离京' };
    }
  }

  // 通用跨城保护：常规后台作息走动（非特召/赴约/出差/押解/迁居）严禁跨城瞬移
  if (reason === 'world' && !isSummonNote && !/赴约|出差|商队|调任|征伐|南巡|亲征|收监|押解|归位|归家|入府|嫁/.test(String(note || ''))) {
    const fromPl = a.location ? world.places[a.location] : null;
    const toPl = world.places[placeId];
    const cityNorm = (pl, pid) => {
      if (!pl) return '';
      if (pl.city) return String(pl.city).replace(/府$/, '');
      if (/^(palace_|capital_)/.test(String(pid || ''))) return '京城';
      if (/^(husband_room|wang_mansion|yang_mansion|tea_house|street|dock|yamen|linjiang_|place_44)/.test(String(pid || ''))) return '临江';
      const nm = String(pl.name || '');
      if (/紫禁城|京城|京师/.test(nm)) return '京城';
      if (/临江/.test(nm)) return '临江';
      return '';
    };
    const cFrom = cityNorm(fromPl, a.location);
    const cTo = cityNorm(toPl, placeId);
    if (cFrom && cTo && cFrom !== cTo) {
      return { ok: false, error: `常规作息禁止跨城瞬移（${cFrom}→${cTo}）` };
    }
  }

  // 红颜私密雅室铁律：除相公、雅室女主人及相公特召外，任何路人/媒婆/常规后台作息严禁闯入当电灯泡！
  const destPlForSanctuary = world.places[placeId];
  if (
    destPlForSanctuary?.privateSanctuary
    && actorId !== 'husband'
    && String(destPlForSanctuary.sanctuaryOwner || '') !== String(actorId)
    && !isSummonNote
    && reason !== 'ui'
  ) {
    return { ok: false, error: '红颜私密雅室闲人免进' };
  }

  // 单一入口铁律：仅针对【相公王府/王宅私密寝室】（绝不把紫禁城妃嫔暖阁或他人自家内室误判为王府寝室！）
  try {
    const destPlace = world.places[placeId];
    const role = String(a.role || '');
    const isHusbandMansionPlace = Boolean(
      destPlace?.owner === 'husband'
      || /^(husband_room|wang_mansion|capital_mansion)/.test(String(placeId))
      || /提督王府|临江·王宅/.test(String(destPlace?.name || ''))
    );
    const homeId = String(a.home || '');
    const goingHome = Boolean(homeId) && (
      String(placeId) === homeId
      || String(world.places?.[homeId]?.parent || '') === String(placeId)
      || String(destPlace?.parent || '') === homeId
    );
    const isMasterFamily = actorId === 'husband'
      || Boolean(a.household)
      || a.spouse === 'husband'
      || ['waner', 'yunnia', 'xiaocui', 'yangzhenhua'].includes(actorId)
      || /正妻|正室|平妻|大娘子|二房|如夫人|侧室|侍妾|通房/.test(role);
    if (isHusbandMansionPlace && !isMasterFamily && !goingHome && isChamberRoom(destPlace) && !isSummonNote) {
      const isCapitalMansion = String(placeId).startsWith('capital_mansion') || /京师·提督王府/.test(String(destPlace?.name || ''));
      if (/伙计|跑堂/.test(role) && !isCapitalMansion) {
        placeId = world.places?.tea_house ? 'tea_house' : 'street';
      } else if (/统领|亲兵|侍卫|护卫|军士|武官|副将|参将|千总|百户/.test(role) || actorId.startsWith('general_')) {
        const barracks = isCapitalMansion
          ? (world.places?.capital_mansion__gate ? 'capital_mansion__gate' : 'capital_mansion')
          : (world.places?.husband_room__barracks ? 'husband_room__barracks' : 'husband_room__gate');
        if (world.places?.[barracks]) placeId = barracks;
      } else {
        // 严格只引至对应王府自家大门，绝不全图乱搜把人踹去别人家的杨府朱漆大门！
        const ownGate = isCapitalMansion
          ? (world.places?.capital_mansion__gate ? 'capital_mansion__gate' : 'capital_street')
          : (world.places?.husband_room__gate ? 'husband_room__gate' : (world.places?.tea_house ? 'tea_house' : 'street'));
        if (world.places?.[ownGate]) placeId = ownGate;
      }
    }

    const outerStaff = /家丁|护院|门房|小厮|马夫|车夫|脚夫/.test(role);
    if (outerStaff && isHusbandMansionPlace && !goingHome && isInnerRoom(destPlace) && !/当值|值房|通禀允入/.test(String(note || '')) && !isSummonNote) {
      const isCapitalMansion = String(placeId).startsWith('capital_mansion') || /京师·提督王府/.test(String(destPlace?.name || ''));
      if (/离场|送客|退下|去忙|散了/.test(String(note || ''))) {
        const gate = isCapitalMansion ? 'capital_mansion__gate' : 'husband_room__gate';
        if (world.places?.[gate]) placeId = gate;
      } else {
        const hall = isCapitalMansion ? 'capital_mansion__hall' : 'husband_room__council';
        if (world.places?.[hall]) placeId = hall;
      }
    }
  } catch { /* 忽略 */ }
  if (a.location === placeId) return { ok: true, moved: false };

  // 真人登着的角色：在线时只有本人点界面才动；离线时 AI 可代演、可听命回家/送客
  const selfMove = /办自己的事|自己走动|送客|听命离场|回家|回房|退下|通禀允入/.test(String(note || ''));
  if (isHumanBound(world, actorId) && reason !== 'ui') {
    const offline = !isHumanOnline(actorId);
    const selfAllowed = selfMove && offline;
    // 真人离线时：允许相公宣召/召见/叫到跟前、神识代演、随行同行入住、暗号开门迎客；在线或未经许可跨场所一律拒绝
    const proxyMove = offline && (
      SUMMON_NOTE_RE.test(String(note || ''))
      || /随行|领路|同行|跟随|暗号|开门|迎客|候约|神识代演|同行入住|开房入住/.test(String(note || ''))
    );
    if (!selfAllowed && !proxyMove) return { ok: false, error: '真人角色不接受世界移动（在线只能本人动；离线可由相公召见代演或回家）' };
  }

  // 刚被主人请走的人：几个时辰内不许自己回来（送客本人除外）
  try {
    const aw = a.awayUntil;
    const summonBypass = SUMMON_NOTE_RE.test(String(note || '')) || /随行|领路|同行/.test(String(note || ''));
    if (aw && !String(note || '').includes('送客') && !summonBypass) {
      const day = Number(world.clock?.day) || 1;
      const hour = Number(world.clock?.hour) || 0;
      const until = Number(aw.day) === day ? Number(aw.hour) : (Number(aw.day) > day ? 99 : hour);
      if (until > hour) return { ok: false, error: '刚被请走，暂不回来' };
      delete a.awayUntil;
    }
  } catch { /* 忽略 */ }

  // 在押犯人：服刑期间严禁常规走动与作息闲逛，只能在狱中或提审
  if (a.jailed && !/(jail|prison|牢|大牢|诏狱)/.test(placeId) && !String(note || '').startsWith('刑满') && !String(note || '').includes('收监') && reason !== 'admin') {
    return { ok: false, error: '在押犯人不可自由移出监牢' };
  }

  const from = a.location || null;
  a.location = placeId;
  a.lastMove = { from, to: placeId, by: reason, note: String(note || '').slice(0, 30), day: world.clock?.day || 1, hour: world.clock?.hour || 0 };
  return { ok: true, moved: true, from, to: placeId };
}

/**
 * 权威同堂同室在场判定（单一真相源）
 * 彻底解决大宅/大酒楼父地点与默认大堂/中堂在场判定割裂的顽疾
 */
export function isSameLocation(loc1, loc2) {
  if (!loc1 || !loc2) return false;
  if (loc1 === loc2) return true;
  // 1. 王宅正房与主寝
  if (['husband_room', 'husband_room__main'].includes(loc1) && ['husband_room', 'husband_room__main'].includes(loc2)) return true;
  // 2. 杨府与杨府中堂大厅（中堂即杨府正厅主客大堂，同处即在场）
  if (['yang_mansion', 'yang_mansion__hall'].includes(loc1) && ['yang_mansion', 'yang_mansion__hall'].includes(loc2)) return true;
  // 3. 运河大酒楼与一层大堂
  if (['place_44', 'place_44__f1'].includes(loc1) && ['place_44', 'place_44__f1'].includes(loc2)) return true;
  // 4. 父子主大堂判定：若一者为父地点，另一者为该父地点的默认大堂（如 X 与 X__hall 或 X__main 或 X__f1）
  if (loc1.startsWith(loc2 + '__') && /hall|main|f1/.test(loc1)) return true;
  if (loc2.startsWith(loc1 + '__') && /hall|main|f1/.test(loc2)) return true;
  return false;
}
