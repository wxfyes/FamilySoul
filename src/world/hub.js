/**
 * 国风沙盒交互中枢聚合引擎（World Hub）
 *
 * 为移动端 App 提供一站式高顺手交互数据（单次请求零冗余）：
 *   1. hud          —— 顶部国风状态栏（当前地点、在场人物胶囊、银两日入、未赴密信数）
 *   2. zones        —— 两级可视化地图（6 大区域宫格 → 房间网格 + 实时屋内在场人 + 唯一 placeId）
 *   3. leads        —— 眼下风声 / 案头待办（红颜赴约 / 内宅家事 / 朝堂暗涌 / 产业商情，一键直达）
 *   4. people       —— 一键寻人四大阵营（内宅妻妾 / 红颜相好 / 皇室后宫 / 朝臣将领）
 *   5. sceneActions —— 随当前场景与在场人物动态生成的 3~5 个快捷互动胶囊
 */

import { isSameLocation } from './position.js';
import { formatPregnancy } from './pregnancy.js';
import { computeFiscalProjection } from './treasury-reform.js';
import { getPropertyNominalIncome, isPropertyOperational } from './properties.js';
import { isInvitePending } from './admirer.js';

function cleanPlaceShort(name = '', stripPrefix = '') {
  let s = String(name || '').trim();
  if (stripPrefix && s.startsWith(stripPrefix)) {
    s = s.slice(stripPrefix.length);
  }
  return s.replace(/^·+/, '').trim() || name;
}

function isActorInviting(a, nowMs) {
  return isInvitePending(a, nowMs, 72 * 3600 * 1000);
}

export function buildWorldHub(world, actorId = 'husband') {
  if (!world) return { ok: false, error: '世界尚未初始化' };
  const nowMs = Date.now();
  const me = world.actors?.[actorId] || world.actors?.husband;
  const myLoc = me?.location || 'husband_room';
  const myPlace = world.places?.[myLoc];
  const myPlaceName = myPlace?.name || myLoc;
  const myCity = String(myPlace?.city || (/^(palace_|capital_)/.test(myLoc) ? '京城' : '临江府'));

  const living = Object.values(world.actors || {}).filter((a) => a && !a.dead && a.name);

  // 按地点预索引在场活人（排除自己）
  const occupantsByPlace = new Map();
  for (const a of living) {
    if (a.id === actorId) continue;
    const loc = a.location;
    if (!loc) continue;
    const arr = occupantsByPlace.get(loc) || [];
    arr.push(a);
    occupantsByPlace.set(loc, arr);
  }

  const actorBrief = (a) => {
    const rel = a.relations?.husband || {};
    const hasPreg = Boolean(a.pregnancy && !a.pregnancy.born && (a.household || a.pregnancy.father === 'husband'));
    const hasInv = isActorInviting(a, nowMs);
    const isCons = Boolean(a.intimacy?.consummated || rel.lover || a.bondsWithHusband === '相好');
    return {
      id: a.id,
      name: a.name,
      role: a.role || a.title || '',
      gender: a.gender || 'female',
      age: Number(a.age) || 0,
      placeId: a.location || '',
      placeName: world.places?.[a.location]?.name || '',
      city: world.places?.[a.location]?.city || a.city || '',
      household: Boolean(a.household),
      royal: Boolean(a.royal),
      isLover: !a.household && isCons,
      trust: Number(rel.trust) || 0,
      desire: Number(rel.desire) || 0,
      pregnancyText: hasPreg ? formatPregnancy(a.pregnancy.days) : '',
      hasInvite: hasInv,
      inviteHint: hasInv ? String(a.pendingInvite.text || '').replace(/^【[^】]+】：?/, '').slice(0, 48) : '',
      canSummon: !a.jailed && a.id !== 'emperor' && a.id !== 'empress_dowager',
    };
  };

  // 同场人物（用于顶部 HUD 与场景胶囊）
  const hereActors = living
    .filter((a) => a.id !== actorId && isSameLocation(a.location, myLoc))
    .sort((x, y) => {
      const sc = (z) => (isActorInviting(z, nowMs) ? 300 : 0)
        + (z.id === 'emperor' ? 250 : 0)
        + (z.royal ? 180 : 0)
        + (z.household ? 140 : 0)
        + (z.origin === 'admirer' ? 120 : 0);
      return sc(y) - sc(x);
    });

  // ── 1. 两级可视化地图 Zones ─────────────────────────────────────
  const placesObj = world.places || {};
  const packRoom = (pid, stripPrefix = '') => {
    const pl = placesObj[pid];
    if (!pl) return null;
    const occs = (occupantsByPlace.get(pid) || [])
      .filter((a) => !/家丁|护院|伙计|跑堂|小二|门房/.test(String(a.role || '')) || a.household || a.royal)
      .slice(0, 4);
    const allCount = (occupantsByPlace.get(pid) || []).length;
    const hasInvite = (occupantsByPlace.get(pid) || []).some((a) => isActorInviting(a, nowMs));
    return {
      id: pid,
      name: pl.name || pid,
      shortName: cleanPlaceShort(pl.name || pid, stripPrefix),
      city: pl.city || '',
      current: pid === myLoc,
      occupants: occs.map((a) => ({
        id: a.id,
        name: a.name,
        role: a.role || '',
        hasInvite: isActorInviting(a, nowMs),
      })),
      totalCount: allCount,
      hasInvite,
    };
  };

  const palaceOrder = [
    'palace_qianqing', 'palace_cining', 'palace_kunning', 'palace_yikun', 'palace_chengqian',
    'palace_zhongcui', 'palace_kunning_west', 'palace_chuxiu', 'palace_chuxiu_west',
    'palace_yonghe', 'palace_changle', 'palace_jingren', 'palace_garden',
    'palace_donggong', 'palace_wenhua', 'palace_wuying', 'palace_neiwufu', 'palace_meridian_gate',
  ];
  const extraPalace = Object.keys(placesObj).filter((k) => k.startsWith('palace_') && !palaceOrder.includes(k));
  const palaceRooms = [...palaceOrder, ...extraPalace].map((id) => packRoom(id, '紫禁城·')).filter(Boolean);

  const capMansionOrder = [
    'capital_mansion__main', 'capital_mansion__hall', 'capital_mansion__east', 'capital_mansion__west',
    'capital_mansion__study', 'capital_mansion__council', 'capital_mansion__garden',
    'capital_mansion__reception', 'capital_mansion__account', 'capital_mansion__store',
    'capital_mansion__barracks', 'capital_mansion__drill', 'capital_mansion__kitchen',
    'capital_mansion__shrine', 'capital_mansion__servant', 'capital_mansion__gate',
  ];
  const extraCapMansion = Object.keys(placesObj).filter((k) => k.startsWith('capital_mansion__') && !capMansionOrder.includes(k));
  const capMansionRooms = [...capMansionOrder, ...extraCapMansion].map((id) => packRoom(id, '京师·提督王府·')).filter(Boolean);

  const capCityIds = [
    'capital_teahouse', 'capital_teahouse_west', 'capital_xiangyun_pavilion',
    'capital_su_mansion',
    'capital_prison', 'capital_street', 'capital_restaurant', 'capital_bank',
    'capital_tianqiao', 'capital_garrison',
  ];
  const extraCapCity = Object.keys(placesObj).filter((k) => {
    if (capCityIds.includes(k) || k.startsWith('palace_') || k.startsWith('capital_mansion')) return false;
    const pl = placesObj[k];
    return pl && (pl.city === '京城' || /^京城·|^京师·/.test(String(pl.name || ''))) && !/大门|院门/.test(String(pl.name || ''));
  });
  const capCityRooms = [...capCityIds, ...extraCapCity.slice(0, 10)].map((id) => packRoom(id, '京城·')).filter(Boolean);

  const ljMansionOrder = [
    'husband_room', 'wang_mansion__main_room', 'wang_mansion_east', 'wang_mansion_west',
    'place_94', 'place_95', 'place_93', 'place_100', 'place_99',
    'husband_room__hall', 'husband_room__council', 'husband_room__gate',
  ];
  const extraLjMansion = Object.keys(placesObj).filter((k) => (k.startsWith('husband_room__') || k.startsWith('wang_mansion')) && !ljMansionOrder.includes(k));
  const seenLjName = new Set();
  const ljMansionRooms = [];
  for (const id of [...ljMansionOrder, ...extraLjMansion]) {
    const rm = packRoom(id, '临江·提督王府·');
    if (!rm || seenLjName.has(rm.shortName)) continue;
    seenLjName.add(rm.shortName);
    ljMansionRooms.push(rm);
  }

  const ljSanctuaryIds = Object.keys(placesObj).filter((k) => {
    const pl = placesObj[k];
    if (!pl || !pl.privateSanctuary) return false;
    const isLj = pl.city === '临江府' || k.startsWith('linjiang_');
    if (!isLj) return false;
    // 若该雅室女主人仍在（未入府搬走）或相公正在里面，展示该专属私密雅室
    const owner = pl.sanctuaryOwner ? world.actors?.[pl.sanctuaryOwner] : null;
    return k === myLoc || (owner && !owner.dead && !owner.household && owner.location === k);
  });
  const ljMarketIds = [
    'place_44', 'tea_house',
    ...ljSanctuaryIds,
    'linjiang_pavilion', 'linjiang_rouge', 'linjiang_embroidery',
    'linjiang_academy', 'wan_hua_lou', 'goods_shop__backdoor', 'goods_shop', 'jiusi',
    'yang_mansion', '临江_estate_1', 'yamen', 'dock', 'street',
  ];
  const ljMarketRooms = [...new Set(ljMarketIds)].map((id) => packRoom(id, '临江·')).filter(Boolean);

  const otherCityRooms = [];
  // 先收录外地岳家府邸（如 江陵·陆府），方便随时登门走亲戚
  for (const [plId, pl] of Object.entries(placesObj)) {
    if (!pl || !pl.isInLawEstate) continue;
    if (pl.city === '京城' || pl.city === '临江府' || plId === 'yang_mansion' || plId === '临江_estate_1' || plId === 'capital_su_mansion') continue;
    const rm = packRoom(plId);
    if (rm) otherCityRooms.push(rm);
  }
  for (const cn of Object.keys(world.cities || {})) {
    if (cn === '临江府' || cn === '临江' || cn === '京城' || cn === '京师') continue;
    const base = cn.replace(/府$|州$|县$/, '');
    const hitId = Object.keys(placesObj).find((k) => {
      const nm = String(placesObj[k]?.name || '');
      return nm.includes(base) && (/主街|大街|长街|府衙|茶栈|码头/.test(nm));
    });
    if (hitId) {
      const rm = packRoom(hitId);
      if (rm) {
        rm.shortName = cn;
        otherCityRooms.push(rm);
      }
    }
    if (otherCityRooms.length >= 16) break;
  }

  const buildZone = (id, title, subtitle, icon, color, rooms) => ({
    id,
    title,
    subtitle,
    icon,
    color,
    roomCount: rooms.length,
    inviteCount: rooms.filter((r) => r.hasInvite).length,
    isHere: rooms.some((r) => r.current),
    rooms,
  });

  const zones = [
    buildZone('palace', '紫禁城 · 皇宫', '乾清宫 · 六宫妃嫔 · 四公主', '🏯', '0xFFF59E0B', palaceRooms),
    buildZone('cap_mansion', '京师 · 提督王府', '一品赐第 · 正房暖阁 · 十六院', '🏛️', '0xFFEC4899', capMansionRooms),
    buildZone('cap_city', '京城 · 坊市雅阁', '翠微茶楼 · 香云茶轩 · 天牢诏狱', '🍵', '0xFF8B5CF6', capCityRooms),
    buildZone('lj_mansion', '临江 · 提督王府', '正房 · 东跨院 · 西厢 · 议事厅', '🏡', '0xFF10B981', ljMansionRooms),
    buildZone('lj_market', '临江 · 产业与雅地', '运河大酒楼 · 画舫 · 胭脂铺 · 绣庄', '🏮', '0xFF3B82F6', ljMarketRooms),
    buildZone('prefectures', '大乾 · 天下诸州府', '苏州 · 扬州 · 杭州 · 金陵等', '🗺️', '0xFF6366F1', otherCityRooms),
  ].filter((z) => z.rooms.length > 0);

  // ── 2. 眼下风声 / 案头待办 Leads（彻底解决无聊不知道怎么下手） ────
  const leads = [];

  // 2a. 红颜密信赴约（最高优先）
  const inviters = living
    .filter((a) => a.id !== actorId && isActorInviting(a, nowMs) && a.location && placesObj[a.location])
    .sort((x, y) => Number(y.pendingInvite.at || 0) - Number(x.pendingInvite.at || 0));
  for (const a of inviters.slice(0, 6)) {
    leads.push({
      id: `invite_${a.id}`,
      category: 'love',
      badge: '💌 红颜密信',
      title: `${a.name}（${a.role || '佳人'}）正在候驾`,
      desc: String(a.pendingInvite.text || '').replace(/^【[^】]+】：?/, '').slice(0, 70),
      placeId: a.location,
      placeName: placesObj[a.location]?.name || '',
      actorId: a.id,
      actionType: 'go',
      actionLabel: '一键赴约',
    });
  }

  // 2b. 未赴约但好感很高的后宫/红颜推荐（无密信时也有可玩的线索）
  if (inviters.length < 2) {
    const hotLadies = living
      .filter((a) => !a.household && a.gender === 'female' && !isActorInviting(a, nowMs)
        && (a.origin === 'admirer' || /^(consort_|empress_|princess_)/.test(a.id))
        && a.location && placesObj[a.location])
      .sort((x, y) => ((Number(y.relations?.husband?.desire) || 0) + (Number(y.relations?.husband?.favor) || 0))
        - ((Number(x.relations?.husband?.desire) || 0) + (Number(x.relations?.husband?.favor) || 0)))
      .slice(0, 3);
    for (const a of hotLadies) {
      const isCons = Boolean(a.intimacy?.consummated);
      leads.push({
        id: `visit_${a.id}`,
        category: 'love',
        badge: isCons ? '🌙 私密幽会' : '🌸 佳人独候',
        title: `${a.name}（${a.role || '佳人'}）独居${cleanPlaceShort(placesObj[a.location]?.name || '', '紫禁城·')}`,
        desc: isCons ? '你们已暗定私情，此刻她正独自在暖阁候你探望。' : '她对你颇有仰慕之意，正独自在雅阁/寝殿闲坐，不妨上门叙旧。',
        placeId: a.location,
        placeName: placesObj[a.location]?.name || '',
        actorId: a.id,
        actionType: 'go',
        actionLabel: '前往探访',
      });
    }
  }

  // 2c. 内宅妻妾关怀（有孕/新婚平妻）
  const wives = living.filter((a) => a.household && a.gender === 'female' && a.id !== actorId);
  const pregWives = wives.filter((a) => a.pregnancy && !a.pregnancy.born);
  for (const wv of pregWives.slice(0, 2)) {
    leads.push({
      id: `preg_${wv.id}`,
      category: 'family',
      badge: '🤱 内宅有喜',
      title: `${wv.name}（${formatPregnancy(wv.pregnancy.days)}）`,
      desc: `此刻在${placesObj[wv.location]?.name || '府中'}静养，得空不妨回去陪她用膳说会儿体己话。`,
      placeId: wv.location || 'husband_room',
      placeName: placesObj[wv.location]?.name || '王府',
      actorId: wv.id,
      actionType: 'go',
      actionLabel: '回房陪伴',
    });
  }
  const unconsWives = wives.filter((a) => !a.intimacy?.consummated && a.location && placesObj[a.location]).slice(0, 2);
  for (const wv of unconsWives) {
    leads.push({
      id: `wife_${wv.id}`,
      category: 'family',
      badge: '🏮 新房候驾',
      title: `${wv.name}（${wv.role || '内眷'}）尚未洞房`,
      desc: `此刻在${placesObj[wv.location]?.name || '王府正房'}候着夫君，今晚可去温存圆房。`,
      placeId: wv.location,
      placeName: placesObj[wv.location]?.name || '',
      actorId: wv.id,
      actionType: 'go',
      actionLabel: '前往暖阁',
    });
  }

  // 2c-2. 岳家回门拜见线索（刚娶进门尚未登门敬茶的岳父）
  const unvisitedFathers = living.filter(
    (a) => a.inLawOf && a.inLawKind === 'father' && a.visitedBySonInLaw === false && a.location && placesObj[a.location],
  );
  for (const dad of unvisitedFathers.slice(0, 2)) {
    leads.push({
      id: `inlaw_${dad.id}`,
      category: 'family',
      badge: '🏮 回门拜见岳家',
      title: `岳父 ${dad.name}（${dad.inLawWifeName || ''}之父 · ${dad.role || '老爷'}）候女婿敬茶`,
      desc: `刚迎娶其爱女入府，正于「${placesObj[dad.location]?.name || '岳府'}」盼一品太保女婿正式登门递帖敬茶。`,
      placeId: dad.location,
      placeName: placesObj[dad.location]?.name || '',
      actorId: dad.id,
      actionType: 'go',
      actionLabel: '登门拜见',
    });
  }

  // 2d. 朝堂、天牢、匪患急务
  const jailedCount = living.filter((a) => a.jailed).length;
  if (jailedCount > 0) {
    leads.push({
      id: 'lead_justice',
      category: 'court',
      badge: '⚖️ 天牢诏狱',
      title: `天牢现有 ${jailedCount} 名在押要犯待提审发落`,
      desc: '可前往天牢诏狱过堂审问、查抄家产、定罪或处决，彻底肃清朝纲。',
      placeId: 'capital_prison',
      placeName: placesObj.capital_prison?.name || '天牢诏狱',
      actionType: 'justice',
      actionLabel: '打开天牢',
    });
  }
  const activeBandits = Object.values(world.bandits || {}).filter((b) => b && !b.quelled);
  if (activeBandits.length > 0) {
    const b0 = activeBandits[0];
    leads.push({
      id: `lead_bandit_${b0.id || '0'}`,
      category: 'court',
      badge: '⚔️ 匪患急报',
      title: `${b0.name || '水陆匪寇'}作乱（兵力 ${b0.strength || '?'}）`,
      desc: `盘踞在${b0.city || '两淮'}一带，可点齐亲兵出征剿平，立功升赏。`,
      actionType: 'army',
      actionLabel: '点兵剿匪',
    });
  }
  if (world.actors?.emperor && !world.actors.emperor.dead) {
    leads.push({
      id: 'lead_emperor',
      category: 'court',
      badge: '🐉 御前奏事',
      title: '天子萧景隆在乾清宫批阅奏折',
      desc: '可入宫面圣商议国是、参奏奸党、讨要封赏或求旨赐婚皇室公主。',
      placeId: world.actors.emperor.location || 'palace_qianqing',
      placeName: placesObj[world.actors.emperor.location || 'palace_qianqing']?.name || '紫禁城·乾清宫',
      actorId: 'emperor',
      actionType: 'go',
      actionLabel: '入宫面圣',
    });
  }

  // 2e. 产业与治国简报
  let fiscalLabel = '国库稳健';
  try {
    const fp = computeFiscalProjection(world);
    fiscalLabel = fp?.verdict?.label || fiscalLabel;
  } catch { /* 忽略 */ }
  const props = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
  const dailyIncome = props.reduce((sum, p) => {
    if (!isPropertyOperational(p)) return sum;
    const base = getPropertyNominalIncome(p);
    const cur = Number(p.incomePerDay) || 0;
    return sum + (cur > 0 && cur <= base * 2.5 ? cur : base);
  }, 0);
  leads.push({
    id: 'lead_business',
    category: 'business',
    badge: '💰 产业度支',
    title: `名下 ${props.length} 处产业日进 ${Math.round(dailyIncome)} 两 · 治国考评「${fiscalLabel}」`,
    desc: '运河大酒楼客商云集，可巡店打探两淮商情与天下谍报。',
    placeId: placesObj.place_44 ? 'place_44' : 'tea_house',
    placeName: placesObj.place_44?.name || '运河码头三层大酒楼',
    actionType: 'go',
    actionLabel: '巡视酒楼',
  });

  // ── 3. 一键寻人四大阵营 People ─────────────────────────────────
  const familyList = living
    .filter((a) => a.id !== actorId && a.household && a.gender === 'female')
    .sort((x, y) => (y.pregnancy && !y.pregnancy.born ? 1 : 0) - (x.pregnancy && !x.pregnancy.born ? 1 : 0))
    .map(actorBrief);

  const loversList = living
    .filter((a) => a.id !== actorId && !a.household && a.gender === 'female' && (
      a.intimacy?.consummated
      || a.relations?.husband?.lover
      || a.bondsWithHusband === '相好'
      || a.origin === 'admirer'
      || /^(consort_|empress_)/.test(a.id)
    ))
    .sort((x, y) => (isActorInviting(y, nowMs) ? 1000 : 0) - (isActorInviting(x, nowMs) ? 1000 : 0)
      || (y.intimacy?.consummated ? 200 : 0) - (x.intimacy?.consummated ? 200 : 0)
      || (Number(y.relations?.husband?.desire) || 0) - (Number(x.relations?.husband?.desire) || 0))
    .map(actorBrief);

  const royalList = living
    .filter((a) => a.id !== actorId && (a.royal || /^(emperor|empress_|consort_|princess_|prince_)/.test(a.id)))
    .sort((x, y) => {
      const rSc = (z) => (z.id === 'emperor' ? 100 : (z.id === 'empress_dowager' ? 95 : (z.id === 'empress_shen' ? 90 : (String(z.id).startsWith('princess_') ? 80 : (String(z.id).startsWith('consort_') ? 70 : 50)))));
      return rSc(y) - rSc(x);
    })
    .map(actorBrief);

  const officialsList = living
    .filter((a) => a.id !== actorId && !a.household && !a.royal && (
      a.inLawOf
      || /^(general_|official_|county_|staff_bj_)/.test(a.id)
      || ['yangshenzhi', 'cuiyuanli', 'hanchong', 'peijingzhi', 'xuzhengdao', 'gaochengen', 'luchengye', 'zhenghuaian', 'npc_accountant_zhou'].includes(a.id)
      || /尚书|侍郎|知府|知县|巡抚|提督|总兵|参将|副将|统领|首辅|御史|掌柜|翰林/.test(String(a.role || ''))
    ))
    .sort((x, y) => {
      const sc = (z) => (z.inLawOf ? (z.inLawKind === 'father' ? 200 : 180) : 0)
        + (z.id === 'yangshenzhi' ? 50 : 0)
        + (Number(z.relations?.husband?.trust) || 0);
      return sc(y) - sc(x);
    })
    .slice(0, 35)
    .map((a) => {
      const b = actorBrief(a);
      if (a.inLawOf && a.inLawLabel) {
        b.role = `【${a.inLawKind === 'father' ? '岳父' : '岳母'}·${a.inLawWifeName || ''}】${b.role || ''}`;
      }
      return b;
    });

  // ── 4. 随场景动态生成的快捷动作胶囊 SceneActions ───────────────
  const sceneActions = [];
  const inPrisonNow = myLoc === 'capital_prison' || myLoc === 'jail_male';
  const prisonerHere = inPrisonNow ? hereActors.find((a) => a && a.jailed) : null;
  const hasEmperor = hereActors.some((a) => a.id === 'emperor');
  const hasDowager = hereActors.some((a) => a.id === 'empress_dowager' || /太后/.test(String(a.role || '')));
  const hasPrivateLady = hereActors.some((a) => a.gender === 'female' && (a.household || a.origin === 'admirer' || /^(consort_|empress_|princess_)/.test(a.id) || a.intimacy?.consummated));
  const leadActor = hereActors[0] || null;

  if (inPrisonNow && prisonerHere) {
    const pn = prisonerHere.name;
    sceneActions.push(
      { label: `🔥 拍案逼供·${pn}`, type: 'say', text: `（惊堂木重重一拍，冷眼俯视跪在血砖上的${pn}）${pn}！进了锦衣卫诏狱还敢存着侥幸？快把幕后指使你的主谋、同党和赃银去向一五一十招出来，本太保尚可留你个全尸！` },
      { label: '📜 亮证攻心', type: 'say', text: `（将一叠暗账口供摔在${pn}面前）别装蒜了！你的同党早已画押招认，铁证俱在，再嘴硬半句，立刻上大刑夹棍！` },
      { label: '✍️ 令其画押录供', type: 'say', text: `来人，把${pn}方才亲口说的话逐字录供成状，押他签字画押按红手印，收入本官卷宗！` },
      { label: '🚶 退堂回府', type: 'go', placeId: placesObj.capital_mansion__main ? 'capital_mansion__main' : 'husband_room' },
    );
  } else if (hereActors.length === 0) {
    sceneActions.push(
      { label: '📜 看眼下风声', type: 'open_hub', tab: 1 },
      { label: '🏡 回正房', type: 'go', placeId: myCity === '京城' && placesObj.capital_mansion__main ? 'capital_mansion__main' : 'husband_room' },
      { label: '👤 找人相伴', type: 'open_hub', tab: 2 },
    );
  } else if (hasEmperor) {
    sceneActions.push(
      { label: '🐉 奏报近况', type: 'say', text: '臣参见陛下，特来向陛下奏报近日两淮与京师政情。' },
      { label: '💍 求旨赐婚', type: 'say', text: '陛下，臣有一桩私情恳请陛下恩准赐婚。' },
      { label: '⚖️ 参奏清党', type: 'say', text: '陛下，臣已查清朝中奸党动向，请陛下准臣便宜行事！' },
      { label: '🚶 告退回府', type: 'go', placeId: placesObj.capital_mansion__main ? 'capital_mansion__main' : 'palace_garden' },
    );
  } else if (hasDowager) {
    sceneActions.push(
      { label: '🙏 拜见太后', type: 'say', text: '臣王甯给太后娘娘请安，不知近日宫中可有什么风言风语传到娘娘耳中？' },
      { label: '🔍 查问嬷嬷', type: 'say', text: '听闻近来有奴才在太后跟前嚼舌根污蔑忠良，臣特来查明究竟！' },
      { label: '🚶 告退', type: 'go', placeId: 'palace_garden' },
    );
  } else if (hasPrivateLady && leadActor) {
    const n = leadActor.name;
    const isRoyalConsort = /^(consort_|empress_)/.test(leadActor.id);
    const isInv = isActorInviting(leadActor, nowMs);
    sceneActions.push(
      {
        label: isInv ? '💌 问密信事由' : '💬 温存说话',
        type: 'say',
        text: isInv ? `我收到你的密信便立刻赶来了，${n}，快与我说说怎么了？` : `${n}，这几日可还安好？我想你得紧。`,
      },
      { label: '🕯️ 宽衣侍寝', type: 'say', text: `（轻轻掩好房门，揽住${n}的细腰）夜色正好，别说外头那些烦心事了，今夜宽衣侍寝吧。` },
      { label: '🎁 赠礼哄人', type: 'open_inventory' },
      { label: '🚶 告辞回府', type: 'go', placeId: myCity === '京城' && placesObj.capital_mansion__main ? 'capital_mansion__main' : 'husband_room' },
    );
    if (isRoyalConsort) {
      sceneActions.splice(2, 0, { label: '🤫 探深宫风声', type: 'say', text: `${n}，宫里近来太后和六宫可有什么动静？悄悄跟我透个底。` });
    }
  } else {
    sceneActions.push(
      { label: '💬 询问近况', type: 'say', text: '近日城中与铺面上可有什么要紧事？一并报上来。' },
      { label: '📜 眼下风声', type: 'open_hub', tab: 1 },
      { label: '👤 找人', type: 'open_hub', tab: 2 },
    );
  }

  return {
    ok: true,
    hud: {
      placeId: myLoc,
      placeName: myPlaceName,
      city: myCity,
      day: Number(world.clock?.day) || 1,
      hour: Number(world.clock?.hour) || 0,
      shichen: world.clock?.shichen || '',
      silver: Math.round((Number(world.assets?.silver) || 0) * 100) / 100,
      dailyIncome: Math.round(dailyIncome),
      fiscalLabel,
      inviteCount: inviters.length,
      jailedCount,
      banditCount: activeBandits.length,
      hereActors: hereActors.slice(0, 8).map(actorBrief),
    },
    zones,
    leads,
    people: {
      family: familyList,
      lovers: loversList,
      royal: royalList,
      officials: officialsList,
    },
    sceneActions,
  };
}
