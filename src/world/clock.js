/**
 * 世界时钟 —— 纯规则模拟，全程不调用大模型
 *
 * 真人机时比：默认 1 真实小时 = 1 世界日（即 2.5 真实分钟 = 1 世界小时）。
 * 用户关掉 App 三天再回来，世界已经走了 72 天。
 */
import {
  loadState,
  saveState,
  appendEvents,
  nextEvent,
  seasonOf,
  weatherOf,
  shichenOf,
  round2,
} from './state.js';
import { runNPCInitiatives } from './actors.js';
import { healWorld } from './heal.js';
import { ensureCourt, forceOf, ensureTerrain } from './state.js';
import { advanceArcs, ensureArcs, resolveArc } from './arcs.js';
import { spreadRumors, addRumor } from './rumors.js';
import { moveActor, isSameLocation } from './position.js';
import { businessHoursFor } from './projects.js';
import { runMilitaryDay, setWarEventSink, runPayday } from './warfare.js';
import { npcStrategyTurn, maybeSpawnWarlord } from './strategy.js';
import { propertySeasonFactor, maybeOutbreak, canalFrozen } from './season.js';
import { runAging } from './aging.js';
import { runMigration, settleMigrants } from './migration.js';
import { evictTrespassers } from './dwelling.js';
import { roomForHour, routineFor } from './room-life.js';
import { formatPregnancy, buildWanerCareText, isRoyalConsortMother, isSecretOuterMother, pickNewbornName } from './pregnancy.js';
import { computeFiscalProjection, applyDailyFiscalConsequences } from './treasury-reform.js';
import { pickProactiveAdmirerLetter } from './admirer.js';
import { advanceWorldTick } from './tick.js';
import { reconcileMoney } from './ledger.js';
import { pruneForeignRooms, buildPremises, buildCourts, settleItinerants } from './residence.js';
import { maybeSpawnBandits, runBanditEcosystem } from './bandits.js';
import { runGentlemenTalk } from './reputation.js';
import { runClanVisits } from './clans.js';
import { driftMarket, bumpMarket, ensureMarket } from './prices.js';
import { addMemory } from './memory.js';
import { isPropertyOperational, getPropertyNominalIncome, calculateDailyIncome } from './properties.js';
import { getHusbandOfficialInfo } from './items.js';

/**
 * 权威推导相公尊称与门房称谓（单一真相源，绝不硬编码都司）
 */
function getHusbandProactiveHonor(world) {
  const off = getHusbandOfficialInfo(world);
  if (!off || !off.hasOffice) {
    return {
      lordCall: '老爷',
      merchantCall: '大东家',
      letterCall: '王少掌柜',
      gatePlace: '临江·王宅·朱漆大门',
    };
  }
  const isTaibao = off.highestTitle.includes('太保') || off.officeKey === 'taizitaibao';
  const isTidu = off.highestTitle.includes('提督') || off.officeKey === 'tiduzongbing' || off.rank.includes('一品');
  const isZongbing = off.highestTitle.includes('总兵') || off.rank.includes('二品');
  const isCapital = String(world.actors?.husband?.city || '') === '京城' || String(world.actors?.husband?.location || '').startsWith('capital_');
  const gatePlace = isCapital
    ? '京师·提督王府·正大门'
    : ((world.places?.wang_mansion || String(world.actors?.husband?.location || '').includes('wang_mansion'))
      ? '临江·提督王府·正门'
      : '临江·王宅·朱漆大门');

  if (isTaibao) {
    return {
      lordCall: '太保爷',
      merchantCall: '太保大人',
      letterCall: '王太保',
      gatePlace,
    };
  }
  if (isTidu) {
    return {
      lordCall: '大帅',
      merchantCall: '提督大帅',
      letterCall: '大帅',
      gatePlace,
    };
  }
  if (isZongbing) {
    return {
      lordCall: '总镇大人',
      merchantCall: '总兵大人',
      letterCall: '王总兵',
      gatePlace,
    };
  }
  return {
    lordCall: `${off.shortCall || '都司'}大人`,
    merchantCall: `${off.shortCall || '都司'}老爷`,
    letterCall: `${off.shortCall || '王都司'}`,
    gatePlace,
  };
}


export const DEFAULT_MS_PER_WORLD_HOUR = 2.5 * 60 * 1000;
export const DEFAULT_TICK_INTERVAL_MS = 2 * 60 * 1000; // 2 分钟心跳：世界推进更细，不用干等 10 分钟
const MAX_STEPS_PER_TICK = 720; // 一次最多补算 30 个世界日
const GOSSIP_HOUR = 8; // 每日辰时（8 点）开市，阿吉报送市井风闻

const DAILY_GOSSIP = [
  '运河码头新到一批徽州客商，正四处打听临江头春茶的行情',
  '城东翟家货栈昨夜又有人在花街喝到天明，翟老板至今未归',
  '知府衙门贴出告示，今春茶税要按新例重核',
  '城南于家酒肆新出了一款茶酒，据说是老板娘亲手调的',
  '县衙巡检徐老虎的人马这几日在西市收例钱，商户多有怨言',
  '紫阳山后的茶路听说塌了一段，运茶的车马要绕远',
  '秦淮画舫来了个会唱曲的清倌人，城里几个公子哥儿天天去捧场',
  '漕帮雷七爷的人在码头清点货船，说要整肃水运规矩',
];

function dailyGossip(day) {
  return DAILY_GOSSIP[Math.abs(day) % DAILY_GOSSIP.length];
}

const PROACTIVE_COOLDOWN_HOURS = 2; // 主动推送按「世界时辰」间隔，至少隔 2 个世界小时

function worldHourStamp(world) {
  return (Number(world.clock?.day) || 1) * 24 + (Number(world.clock?.hour) || 0);
}

/**
 * 排队一条「世界主动找上门」的请求。
 *
 * 注意：这里**不写台词**——只登记「该她开口了」这个事实（reason + 事实材料），
 * 真正的措辞由天道（大模型）在发送前现写，见 pet-service.generateProactive()。
 * fallback 仅在大模型不可用时兜底，绝不作日常文案。
 */
import { openCorrespondence } from './correspondence.js';

export function queueProactive(
  world,
  {
    text = null,
    reason = 'proactive',
    facts = {},
    fallback = null,
    speaker = null,
    place = null,
    actorId = null,
    placeId = null,
    isLetter = undefined,
    type = 'proactive',
    to = 'husband',
    atMs = Date.now(),
    force = false,
    kind = null,
    source = null,
    privacy = null,
    threadId = null,
    requiresConsent = null,
  } = {},
) {
  if (!text && !fallback && !reason) return false;
  const stamp = worldHourStamp(world);
  const last = Number(world.flags.lastProactiveStamp) || 0;
  if (!force && last > 0 && stamp - last < PROACTIVE_COOLDOWN_HOURS) return false;
  world.flags.lastProactiveStamp = stamp;
  world.proactive = Array.isArray(world.proactive) ? world.proactive : [];

  const person = Boolean(speaker && speaker !== '提示' && speaker !== '系统提示') || Boolean(actorId);
  const resolvedKind = kind || (isLetter ? 'letter' : (kind === 'visit' ? 'visit' : (person ? 'report' : 'system')));
  const resolvedSource = source || (person ? `回话·${speaker || actorId}` : '系统提示');
  const resolvedPrivacy = privacy || 'private';
  let resolvedThreadId = threadId || null;
  if (!resolvedThreadId && person && (text || fallback)) {
    try {
      const thread = openCorrespondence(world, {
        fromId: actorId || '', fromName: speaker || '', to,
        kind: resolvedKind, privacy: resolvedPrivacy,
        placeId: placeId || '', placeName: place || '', source: resolvedSource,
        text: String(text || fallback).trim(),
        requiresConsent: requiresConsent ?? resolvedKind === 'visit',
        key: `proactive:${to}:${actorId || speaker}:${String(reason || '')}:${String(text || fallback).slice(0, 24)}`,
      });
      if (thread) resolvedThreadId = thread.id;
    } catch { /* 忽略 */ }
  }

  world.proactive.push({
    id: `p_${stamp}_${world.proactive.length}_${Math.floor(Math.random() * 1000)}`,
    type,
    to,
    reason,
    facts,
    text,
    fallback,
    speaker,
    place,
    actorId,
    placeId,
    isLetter,
    kind: resolvedKind,
    source: resolvedSource,
    privacy: resolvedPrivacy,
    threadId: resolvedThreadId,
    requiresConsent: Boolean(requiresConsent ?? (resolvedKind === 'visit')),
    at: atMs,
    day: world.clock.day,
    hour: world.clock.hour,
  });
  if (world.proactive.length > 20) world.proactive = world.proactive.slice(-20);
  return true;
}

function applyEffects(world, effects = []) {
  for (const eff of effects) {
    if (eff.type === 'relation') {
      const actor = world.actors?.[eff.target];
      const rel = actor?.relations?.husband;
      if (rel && typeof rel[eff.field] === 'number') {
        rel[eff.field] = Math.max(0, Math.min(100, rel[eff.field] + Number(eff.delta || 0)));
      }
    } else if (eff.type === 'silver') {
      world.assets.silver = round2((world.assets.silver || 0) + Number(eff.delta || 0));
    } else if (eff.type === 'reputation') {
      world.flags.reputation = (Number(world.flags.reputation) || 0) + Number(eff.delta || 0);
    }
  }
}

/** 新的一天：结算日流水（市井风闻改到每日辰时播报，见 advanceHour）*/
function advancePregnancies(world, events) {
  for (const a of Object.values(world.actors || {})) {
    const pg = a?.pregnancy;
    if (!pg || !pg.sinceDay) continue;
    const days = world.clock.day - Number(pg.sinceDay);
    pg.days = days;
    // 足月（约 280 天）→ 生下孩子，变成世界里真正的人
    if (days >= 280 && !pg.born) {
      pg.born = true;
      world.flags.npcSeq = (Number(world.flags.npcSeq) || 0) + 1;
      const id = `npc_${world.flags.npcSeq}`;
      const boy = Math.random() < 0.5;
      const GIVEN_BOY = ['承宗', '景行', '念祖', '守拙', '明远', '亦安'];
      const GIVEN_GIRL = ['念慈', '柔嘉', '清婉', '静姝', '如珍', '亦宁'];
      const pool = boy ? GIVEN_BOY : GIVEN_GIRL;
      const given = pool[Math.floor(Math.random() * pool.length)];

      // 判定母亲是否王宅内眷（沈婉儿、林芸娘、小翠等）
      const isWangHousehold = Boolean(a.household) || ['husband_room', 'backyard', 'tea_house'].includes(a.home);
      let surname = '王';
      let socialFather = 'husband';
      let socialFatherName = '相公王甯';

      if (!isWangHousehold) {
        // 查母亲的合法丈夫（如紫嫣/刘文霞配偶为于子归/yujie）
        const spouseId = a.spouse || (a.id === 'liuwenxia' ? 'yujie' : null);
        const spouse = spouseId ? world.actors?.[spouseId] : null;
        if (spouse) {
          socialFather = spouse.id;
          socialFatherName = spouse.name;
          surname = spouse.name ? spouse.name[0] : '于';
        } else {
          surname = a.name ? a.name[0] : '王';
        }
      }

      const babyName = `${surname}${given}`;
      world.actors[id] = {
        id,
        name: babyName,
        role: `${a.name}${boy ? '所生之子' : '所生之女'}`,
        gender: boy ? 'male' : 'female',
        origin: 'spawned',
        household: isWangHousehold,
        home: a.home || a.location,
        location: a.location,
        bornDay: world.clock.day,
        goals: ['长大成人'],
        fatherSocial: socialFather,
        fatherBlood: pg.father || 'husband',
        relations: { husband: { trust: 50, desire: 0, fear: 0, grievance: 0 } },
        schedule: [],
      };
      a.pregnancy = { ...pg, bornDay: world.clock.day };
      events.push(
        nextEvent(world, {
          action: 'birth',
          actor: a.id,
          place: a.location,
          payload: { text: `${a.name}诞下${babyName}` },
          isPublic: true,
        }),
      );
      if (isWangHousehold) {
        addMemory(world, { text: `第${world.clock.day}日，${a.name}为王家诞下${boy ? '一子' : '一女'}，取名${babyName}，入王家族谱`, about: [a.id, 'husband', id], visible: 'public' });
      } else {
        // 社会明面：归夫家
        addMemory(world, { text: `第${world.clock.day}日，${a.name}为${socialFatherName}诞下${boy ? '一子' : '一女'}，取名${babyName}，随夫姓归于家`, about: [a.id, socialFather, id], visible: 'public' });
        // 天道暗面：相公血脉
        addMemory(world, { text: `第${world.clock.day}日，${a.name}所诞${babyName}（归${socialFatherName}名下），实为相公暗中骨血`, about: [a.id, 'husband', id], visible: 'private' });
      }
      console.log(`[World] ${a.name}临盆，孩子入世：${babyName}（${boy ? '子' : '女'}，社会父亲:${socialFatherName}，暗父:相公）`);
    }
  }
}

export function buildMorningReport(world) {
  const day = world.clock?.day || 1;
  // ⑦ 优先从真实流言/事件提取风闻
  let gossip = '';
  if (Array.isArray(world.rumors) && world.rumors.length > 0) {
    const freshRumor = world.rumors.slice().reverse().find(r => r && (r.text || r.title));
    if (freshRumor) gossip = freshRumor.text || freshRumor.title;
  }
  if (!gossip) {
    gossip = dailyGossip(day);
  }

  const props = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
  let incomeTotal = 0;
  const highlights = [];
  for (const p of props) {
    if (p.owner === 'husband' || p.keeper === 'husband') {
      incomeTotal += Number(p.incomePerDay || 0);
    }
    if (p.todayHighlight) {
      highlights.push(p.todayHighlight);
    }
  }
  incomeTotal = Math.max(85.0, Math.round(incomeTotal * 100) / 100);
  const highlightText = highlights.length > 0 ? `；其中【商情进项】：${highlights.slice(0, 2).join('；')}` : '';

  // 身孕喜讯汇报：严分内外！府中早报只汇报内宅妻妾（household === true），绝不将皇后/妃嫔或府外私密人妻混入早报穿帮！
  const pregs = Object.values(world.actors || {}).filter((a) => a?.pregnancy && !a.pregnancy.born && a.household);
  let pregText = '';
  if (pregs.length > 0) {
    pregText = `，后院${pregs.map((a) => `${a.name}娘子已${formatPregnancy(a.pregnancy.days)}`).join('、')}`;
  }

  // ⑧ 婉儿早膳动态：婉儿在府且无怨怼才备早膳，否则不假借其名
  const waner = world.actors?.waner;
  const wanerGrievance = Number(waner?.relations?.husband?.grievance || 0);
  const wanerInHome = ['husband_room', 'backyard', 'tea_house'].includes(waner?.location);
  let wifeAction = '伙计已备下洗漱热水，请相公梳洗！';
  if (wanerInHome && wanerGrievance < 20) {
    wifeAction = '正房大娘子已吩咐备下早膳，请相公洗漱！';
  } else if (wanerInHome) {
    wifeAction = '大娘子正在书斋核账，吩咐备了清粥小菜，请相公洗漱。';
  }

  return `相公早！阿吉给相公请安！昨儿咱们运河大酒楼、码头茶栈与老茶坊各处流水共大进账 ${incomeTotal} 两白银${highlightText}${pregText}；城里风闻说：${gossip}；${wifeAction}`;
}

function runLocalEconomy(world, events) {
  const day = world.clock?.day ?? 1;
  const season = world.clock?.season || 'spring';
  for (const [name, ct] of Object.entries(world.cities || {})) {
    if (!ct) continue;
    // 物价向常价回归，再叠加季节与灾荒
    const drift = Math.round((100 - (Number(ct.price) || 100)) * 0.2);
    ct.price = Math.max(50, Math.min(300, Math.round((Number(ct.price) || 100) + drift)));
    const gp = Number(world.flags?.grainPressure) || 1;
    if (gp !== 1) ct.price = Math.max(50, Math.min(300, Math.round(ct.price * gp)));

    // 天灾：小概率
    if (Math.random() < 0.00015) {   // 每城每天 0.015%：全国约 120 天一场大灾
      const kind = ['旱', '涝', '蝗', '雪灾'][Math.floor(Math.random() * 4)];
      ct.price = Math.min(300, Math.round((Number(ct.price) || 100) * 1.25));
      ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 6);
      events.push(
        nextEvent(world, {
          action: 'disaster',
          actor: 'system',
          place: ct.region || null,
          payload: { text: `${name}遭${kind}，粮价上涨` },
          isPublic: true,
        }),
      );
    }

    // 税：占城者收，朝廷的城不归你
    const tax = Math.max(0, Math.min(50, Number(ct.tax) || 0));
    if (ct.owner === 'wangjia') {
      const gain = Math.round(((Number(ct.wealth) || 30) * tax) / 100 / 5 * 100) / 100;
      if (gain > 0) {
        world.assets.silver = Math.round(((Number(world.assets.silver) || 0) + gain) * 100) / 100;
      }
      // 税越高，民心越散
      ct.unrest = Math.max(0, Math.min(100, (Number(ct.unrest) || 0) + Math.round(tax / 8)));
    } else {
      const unrestDelta = tax >= 30 ? 3 : tax >= 20 ? 2 : tax >= 15 ? 1 : -1;
      ct.unrest = Math.max(0, Math.min(100, (Number(ct.unrest) || 0) + unrestDelta));
    }

    // 民心涣散到极点 → 民变
    if ((Number(ct.unrest) || 0) >= 85 && Math.random() < 0.15) {
      ct.owner = 'court';
      ct.unrest = 60;
      events.push(
        nextEvent(world, {
          action: 'revolt',
          actor: 'system',
          place: ct.region || null,
          payload: { text: `${name}民变，城池易手` },
          isPublic: true,
        }),
      );
    }
  }
}

/**
 * 朝廷不会坐着看：通缉高、占城多 → 压力上升 → 派兵围剿
 * 只算"阻力与代价"，不写台词。
 */
/** 每 5 天开一次朝议：朝廷要自己下旨，不是只会围剿 */
/** 到日子就传人：原告被告押到县衙，开审 */
function runHearings(world, events) {
  const day = Number(world.clock?.day) || 1;
  const hour = Number(world.clock?.hour) || 0;
  for (const c of world.cases || []) {
    if (!c) continue;
    // 老案子（只有 filed）补上开庭日，别永远卡着
    if (c.status === 'filed') {
      c.status = 'summoned';
      if (!Number(c.hearDay)) c.hearDay = day;
      if (!Number(c.hearHour)) c.hearHour = 9;
    }
    if (c.status !== 'summoned') continue;
    if (day < Number(c.hearDay || 0)) continue;
    if (day === Number(c.hearDay) && hour < Number(c.hearHour || 9)) continue;
    const p1 = world.actors?.[c.whoId];
    const p2 = world.actors?.[c.againstId];
    // 真人被告不硬拽，等他自己去；超过两天缺席审
    const husbandParty = c.whoId === 'husband' || c.againstId === 'husband';
    const lateDays = day - Number(c.hearDay || day);
    if (husbandParty && lateDays < 2) {
      const hus = world.actors.husband;
      if (!hus || hus.location !== 'yamen') continue;
    }
    if (p1 && p1.id !== 'husband') moveActor(world, p1.id, 'yamen', 'world', '升堂');
    if (p2 && p2.id !== 'husband') moveActor(world, p2.id, 'yamen', 'world', '升堂');
    c.status = 'hearing';
    events.push(nextEvent(world, { action: 'hearing', actor: c.againstId, place: 'yamen', payload: { text: `县衙开审：${c.who}告${c.against}` }, isPublic: true }));
  }
}

/**
 * 生老病死：会生、会老、会病、会死，死了产业要有人接。
 * 只给概率与代价，不写台词。
 */
function runLifecycle(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  world.flags = world.flags || {};

  // ① 生子：孕期满 280 天（严分三类：王府内宅随王姓入家谱 / 深宫后妃随皇姓萧封皇嗣私下暗认 / 府外人妻外室私密相认绝不穿帮）
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || !a.pregnancy || a.pregnancy.born) continue;
    a.pregnancy.days = (Number(a.pregnancy.days) || 0) + 1;
    if (a.pregnancy.days < 280) continue;
    a.pregnancy.born = true;
    const fatherId = a.pregnancy.father || 'husband';
    world.flags.npcSeq = (Number(world.flags.npcSeq) || 0) + 1;
    const cid = `npc_${world.flags.npcSeq}`;
    const isBoy = Math.random() < 0.5;
    const childName = pickNewbornName(world, a, isBoy);
    const royalMother = isRoyalConsortMother(a);
    const outerMother = isSecretOuterMother(a);

    if (royalMother) {
      // 紫禁城皇后/六宫妃嫔诞子：明面随皇姓封皇子/皇女养于母妃寝宫，皇帝蒙在鼓里龙颜大悦，私下唯相公与娘娘暗认亲生骨肉！
      world.actors[cid] = {
        id: cid,
        name: childName,
        role: isBoy ? `大乾皇子（${a.name}所出）` : `大乾皇女（${a.name}所出）`,
        gender: isBoy ? 'male' : 'female',
        origin: 'spawned',
        royal: true,
        age: 0,
        bornDay: day,
        household: false,
        home: a.home || a.location || 'palace_kunning',
        location: a.home || a.location || 'palace_kunning',
        city: '京城',
        parents: [a.id, 'emperor'],
        secretFather: fatherId,
        secretLineageNote: `明面上随皇姓「萧」为大乾皇嗣、天子龙颜大悦，实为太子太保王甯与${a.name}的亲生骨肉，唯二人心知肚明、对外绝口不提。`,
        relations: { husband: { trust: 50, desire: 0, fear: 0, grievance: 0 } },
        schedule: [],
      };
      addMemory(world, {
        text: `【深宫暗认亲嗣】${a.name}诞下${isBoy ? '皇子' : '皇女'}「${childName}」，明面上随皇姓认作天子龙嗣、朝野同庆，实则是你王甯的亲生骨肉，唯你与${a.name}私下暗认、守口如瓶。`,
        day,
        about: [a.id, 'husband'],
        visible: 'private',
        kind: 'major',
      });
      events.push(nextEvent(world, {
        action: 'birth',
        actor: a.id,
        place: a.location,
        payload: { text: `紫禁城大喜：${a.name}诞下${isBoy ? '皇子' : '皇女'}「${childName}」，天子萧景隆龙颜大悦` },
        isPublic: true,
      }));
      queuePush?.({
        to: 'husband',
        reason: 'birth',
        facts: { 宫中秘喜: `${a.name}诞下${isBoy ? '皇子' : '皇女'}「${childName}」（明面皇嗣、暗为亲生）` },
        fallback: `【大内秘信】${a.name}平安诞下${isBoy ? '皇子' : '皇女'}「${childName}」。明面上天子大喜以为喜得龙嗣，娘娘托心腹悄悄递话与你：母子平安，孩儿眉眼像极了你，对外切记守口如瓶。`,
        force: true,
      });
    } else if (outerMother) {
      // 府外人妻 / 私密外室诞子：不入王府明面家谱、不惊动正妻后院，私密暗认
      world.actors[cid] = {
        id: cid,
        name: childName,
        role: `${a.name}的${isBoy ? '儿子' : '女儿'}`,
        gender: isBoy ? 'male' : 'female',
        origin: 'spawned',
        age: 0,
        bornDay: day,
        household: false,
        home: a.home || a.location || 'street',
        location: a.home || a.location || 'street',
        city: a.city || '临江府',
        parents: [a.id, fatherId],
        secretFather: fatherId,
        secretLineageNote: `实为王甯与${a.name}的亲生骨肉，养于府外、秘不示人，不惊动内宅。`,
        relations: { husband: { trust: 45, desire: 0, fear: 0, grievance: 0 } },
        schedule: [],
      };
      addMemory(world, {
        text: `【府外秘喜】${a.name}平安诞下${isBoy ? '儿子' : '女儿'}「${childName}」，系你王甯亲生骨肉，暂养于她处、私下照拂，不惊动内宅正妻。`,
        day,
        about: [a.id, 'husband'],
        visible: 'private',
        kind: 'major',
      });
      events.push(nextEvent(world, {
        action: 'birth',
        actor: a.id,
        place: a.location,
        payload: { text: `${a.name}平安添了${isBoy ? '个儿子' : '个女儿'}「${childName}」` },
        isPublic: false,
      }));
      queuePush?.({
        to: 'husband',
        reason: 'birth',
        facts: { 私密添丁: `${a.name}诞下「${childName}」` },
        fallback: `【私信报喜】${a.name}平安诞下${isBoy ? '儿子' : '女儿'}「${childName}」，母子平安，正盼你得空悄悄过去瞧瞧孩儿。`,
        force: true,
      });
    } else {
      // 王府内宅妻妾（含赐婚入府公主）：明媒正娶、随王姓、入王府家谱
      world.actors[cid] = {
        id: cid,
        name: childName,
        role: `王府${isBoy ? '公子' : '千金'}（${a.name}所生）`,
        gender: isBoy ? 'male' : 'female',
        origin: 'spawned',
        age: 0,
        bornDay: day,
        household: true,
        home: a.home || 'husband_room',
        location: a.home || 'husband_room',
        city: a.city || '临江府',
        parents: [a.id, fatherId],
        relations: { husband: { trust: 50, desire: 0, fear: 0, grievance: 0 } },
        schedule: [],
      };
      addMemory(world, {
        text: `王府大喜：${a.name}诞下${isBoy ? '公子' : '千金'}「${childName}」，母子平安。`,
        day,
        about: [a.id, 'husband'],
        visible: 'public',
        kind: 'major',
      });
      events.push(nextEvent(world, {
        action: 'birth',
        actor: a.id,
        place: a.location,
        payload: { text: `${a.name}添了${isBoy ? '个儿子' : '个女儿'}「${childName}」` },
        isPublic: true,
      }));
      queuePush?.({
        to: 'husband',
        reason: 'birth',
        facts: { 生子: `${a.name}（${childName}）` },
        fallback: `王府大喜！${a.name}平安诞下${isBoy ? '公子' : '千金'}「${childName}」，母子平安！`,
        force: true,
      });
    }
  }

  // ② 衰老与病亡：按现实年死亡率换算为日概率（65岁以下不无故老死；天子/家眷/在任朝堂重臣不因随机掷骰子暴毙，其生死归于剧情与司法因果）
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.id === 'husband' || a.id === 'emperor') continue;
    if (a.household || a.spouse === 'husband' || a.humanBound) continue;
    if (a.office || a.faction || a.emperorListOrder) continue;
    // 长岁统一由 aging.js 负责（此处不再重复加岁）
    const age = Number(a.age) || 20;
    if (age < 65) continue;
    const annualProb = Math.min(0.25, (age - 64) * 0.015);
    const dailyProb = annualProb / 365;
    if (Math.random() > dailyProb) continue;
    a.dead = true;
    a.deadDay = day;
    a.deadReason = '年迈病故';
    a.pendingDeath = true;
    events.push(nextEvent(world, { action: 'death', actor: a.id, place: a.location, payload: { text: `${a.name}年迈病故` }, isPublic: true }));
    addMemory(world, { text: `${a.name}年迈病故了`, day, about: [a.id, 'husband'], visible: 'private' });
    queuePush?.({ to: 'husband', reason: 'death', facts: { 丧: a.name }, fallback: `${a.name}年迈去了。`, force: true });
  }

  // ③ 继承：死人名下的产业，交给配偶或子女
  for (const a of Object.values(world.actors || {})) {
    if (!a || !a.pendingDeath) continue;
    delete a.pendingDeath;
    const kids = Object.values(world.actors || {}).filter((x) => x && !x.dead && Array.isArray(x.parents) && x.parents.includes(a.id));
    const heir = kids[0] || Object.values(world.actors || {}).find((x) => x && !x.dead && x.id !== a.id && x.home === a.home && x.id !== 'husband');
    for (const pr of world.assets?.properties || []) {
      if (!pr) continue;
      if (pr.owner === a.id) pr.owner = heir ? heir.id : 'husband';
      if (pr.keeper === a.id) pr.keeper = heir ? heir.id : 'husband';
    }
    if (heir) {
      events.push(nextEvent(world, { action: 'inherit', actor: heir.id, place: heir.location, payload: { text: `${heir.name}接了${a.name}的产业` }, isPublic: true }));
      console.log(`[Life] ${a.name}身后，产业归${heir.name}`);
    }
  }
}

/** 民间案子：民心越乱，案子越多。只记事实，不写过程。 */
function runPettyCrimes(world, events) {
  const day = Number(world.clock?.day) || 1;
  const hour = Number(world.clock?.hour) || 0;
  // 刑满释放
  for (const a of Object.values(world.actors || {})) {
    if (!a || !a.jailed) continue;
    if (day >= Number(a.jailed.untilDay || 0)) {
      delete a.jailed;
      moveActor(world, a.id, a.home || 'street', 'world', '刑满释放');
      a.activity = { text: '重获自由', at: world.clock?.hour || 0, day };
      events.push(nextEvent(world, { action: 'released', actor: a.id, place: a.location, payload: { text: `${a.name}刑满出狱` }, isPublic: true }));
    } else {
      if (!/(jail|牢|大牢)/.test(String(a.location || ''))) {
        const jailLoc = a.gender === 'female' ? 'jail_female' : 'jail_male';
        if (world.places?.[jailLoc]) {
          a.location = jailLoc;
        }
      }
      a.activity = { text: '大牢服刑', at: world.clock?.hour || 0, day };
      if (Array.isArray(world.party?.husband)) {
        world.party.husband = world.party.husband.filter((pid) => pid !== a.id);
      }
    }
  }
  // 每天只查一次（卯时或之后第一次到）；步进/补算也能触发
  if (hour < 6) return;
  world.flags = world.flags || {};
  if (world.flags.pendingCase && !world.flags.pendingCase.city) world.flags.pendingCase = null;
  if (Number(world.flags.crimeCheckedDay) === day) return;
  world.flags.crimeCheckedDay = day;
  const cities = Object.values(world.cities || {}).filter(Boolean);
  if (!cities.length) return;
  const avgUnrest = cities.reduce((s, c) => s + (Number(c.unrest) || 0), 0) / cities.length;
  const p = 0.2 + Math.min(0.4, avgUnrest / 200);
  if (Math.random() > p) return;
  // 只决定"哪座城出了事"，案情由天道现写
  // 城市是按「名字」做 key 的，对象里不一定有 name 字段
  const entries = Object.entries(world.cities || {}).filter(([, c]) => c && !c.dead);
  const worst = entries.sort((x, y) => (Number(y[1].unrest) || 0) - (Number(x[1].unrest) || 0))[0];
  if (!worst) return;
  const worstName = String(worst[1].name || worst[0] || '');
  world.flags = world.flags || {};
  if (!world.flags.pendingCase || !world.flags.pendingCase.city) {
    world.flags.pendingCase = { city: worstName, day };
  }
}

/** 补缺：位子空了，就从举人里选人补上；没举人就现补一个 */
function runAppointments(world, events) {
  const offices = world.court?.offices || {};
  const vacancies = Object.entries(offices).filter(([, o]) => o && o.vacant);
  if (!vacancies.length) return;
  const pool = Object.values(world.actors || {}).filter(
    (a) => a && !a.dead && a.id !== 'husband' && ['秀才', '举人', '进士'].includes(String(a.rank || '')),
  ).sort((x, y) => (Number(y.study) || 0) - (Number(x.study) || 0));
  for (const [key, off] of vacancies.slice(0, 2)) {
    const pick = pool.find((a) => !a.officeKey);
    if (pick) {
      pick.officeKey = key;
      pick.role = off.title || pick.role;
      off.holder = pick.id;
      off.vacant = false;
      events.push(nextEvent(world, { action: 'appoint', actor: pick.id, place: null, payload: { text: `${pick.name}补${off.title || key}缺` }, isPublic: true }));
      continue;
    }
    // 没人可用：现补一个候补官
    const SURNAMES = ['孙', '马', '朱', '胡', '郭', '何', '高', '林', '罗', '郑'];
    const sn = SURNAMES[Math.abs(String(key).length * 7 + Number(world.clock?.day || 1)) % SURNAMES.length];
    world.flags = world.flags || {};
    world.flags.npcSeq = (Number(world.flags.npcSeq) || 0) + 1;
    const id = `npc_${world.flags.npcSeq}`;
    const title = String(off.title || '地方官');
    world.actors[id] = {
      id, name: `${sn}${title.slice(0, 2)}`, role: title, gender: 'male', origin: 'spawned',
      home: 'yamen', location: 'yamen', officeKey: key, rank: '进士', study: 70,
      goals: ['坐稳这个位子'], relations: { husband: { trust: 25, desire: 0, fear: 0, grievance: 0 } },
      schedule: [{ at: 9, do: '升堂理事', place: 'yamen' }],
    };
    off.holder = id;
    off.vacant = false;
    events.push(nextEvent(world, { action: 'appoint', actor: id, place: 'yamen', payload: { text: `${world.actors[id].name}补${title}缺` }, isPublic: true }));
  }
}

/** 御案上的折子：言官会弹劾地方官 */
function runMemorials(world, events) {
  const day = Number(world.clock?.day) || 1;
  if (day % 4 !== 0) return;
  if (Math.random() > 0.5) return;
  const officials = Object.entries(world.court?.offices || {})
    .filter(([k, o]) => o && o.holder && k.startsWith('city:'))
    .map(([, o]) => o);
  if (!officials.length) return;
  const off = officials[Math.floor(Math.random() * officials.length)];
  const holder = world.actors?.[off.holder];
  if (!holder) return;
  world.memorials = Array.isArray(world.memorials) ? world.memorials : [];
  if (world.memorials.some((m) => m && m.againstId === holder.id && m.status === 'pending')) return;
  world.flags = world.flags || {};
  world.flags.memorialSeq = (Number(world.flags.memorialSeq) || 0) + 1;
  const claims = ['贪墨税银', '纵容家奴横行', '虚报灾情冒赈', '办案受贿', '私加火耗'];
  world.memorials.push({
    id: `memorial_${world.flags.memorialSeq}`,
    against: holder.name, againstId: holder.id, office: off.title || '',
    claim: claims[Math.floor(Math.random() * claims.length)],
    day, status: 'pending',
  });
  events.push(nextEvent(world, { action: 'memorial', actor: 'court', place: null, payload: { text: `御案上多了一份弹劾${holder.name}的折子` }, isPublic: true }));
}

function markCourtDecree(world) {
  const day = Number(world.clock?.day) || 1;
  world.court = world.court || {};
  if (world.court.pendingDecree) return;
  const last = Number(world.court.lastDecreeDay) || 0;
  if (day - last < 5) return;
  world.court.pendingDecree = true;
}

/** 把一道旨意落到天下：加税/减税/征役/赈灾/严打/大赦 */
export function applyDecree(world, events, d) {
  const kind = String(d?.action || 'raise_tax');
  const amount = Math.max(0, Math.min(60, Number(d?.amount) || 10));
  const cities = Object.values(world.cities || {}).filter(Boolean);
  const eff = (fn) => cities.forEach(fn);
  if (kind === 'raise_tax') {
    eff((c) => { c.tax = Math.min(50, (Number.isFinite(Number(c.tax)) ? Number(c.tax) : 10) + Math.round(amount / 2)); c.unrest = Math.min(100, (Number(c.unrest) || 0) + 4); });
  } else if (kind === 'lower_tax') {
    eff((c) => { c.tax = Math.max(0, (Number.isFinite(Number(c.tax)) ? Number(c.tax) : 10) - Math.round(amount / 2)); c.unrest = Math.max(0, (Number(c.unrest) || 0) - 3); });
  } else if (kind === 'corvee') {
    eff((c) => { c.unrest = Math.min(100, (Number(c.unrest) || 0) + 7); c.price = Math.min(300, Math.round((Number(c.price) || 100) * 1.05)); });
  } else if (kind === 'relief') {
    eff((c) => { c.unrest = Math.max(0, (Number(c.unrest) || 0) - 8); c.price = Math.max(50, Math.round((Number(c.price) || 100) * 0.9)); });
  } else if (kind === 'crackdown') {
    eff((c) => { c.unrest = Math.min(100, (Number(c.unrest) || 0) + 3); });
  } else if (kind === 'amnesty') {
    eff((c) => { c.unrest = Math.max(0, (Number(c.unrest) || 0) - 5); });
  }
  world.court = world.court || {};
  world.court.decisions = Array.isArray(world.court.decisions) ? world.court.decisions : [];
  world.court.lastDecreeDay = world.clock?.day || 1;
  world.court.decisions.push({ day: world.clock?.day || 1, text: String(d?.decree || ''), action: kind, amount });
  if (world.court.decisions.length > 30) world.court.decisions = world.court.decisions.slice(-30);
  if (Array.isArray(events)) {
    events.push(nextEvent(world, {
      action: 'decree',
      actor: 'court',
      place: null,
      payload: { text: String(d?.decree || '朝廷下旨') },
      isPublic: true,
    }));
  }
  return kind;
}

function runCourtReaction(world, events, queuePush) {
  const day = world.clock?.day ?? 1;
  world.flags = world.flags || {};
  const mine = Object.entries(world.cities || {}).filter(([, c]) => c.owner === 'wangjia' || String(c.owner || '').startsWith('actor_'));
  const threat = (Number(world.wanted) || 0) * 0.5 + mine.length * 20 + (Number(world.reputation) || 0) * 0.2;
  let pressure = Number(world.flags.courtPressure) || 0;
  pressure = Math.max(0, pressure + (threat > 55 ? 12 : -4));
  world.flags.courtPressure = Math.min(100, pressure);

  if (threat <= 55 || pressure < 45) return;
  if (Math.random() > 0.5) return;

  // 挑一座"非朝廷"的城来打
  const target = mine.length ? mine[Math.floor(Math.random() * mine.length)] : null;
  const attackerPower = 250 + pressure * 8;
  if (!target) {
    // 没城：抄你的产业
    const props = world.assets?.properties || [];
    if (props.length) {
      const p = props[Math.floor(Math.random() * props.length)];
      const loss = Math.round((Number(p.incomePerDay) || 0) * 0.3 * 100) / 100;
      p.incomePerDay = Math.max(0, Math.round(((Number(p.incomePerDay) || 0) - loss) * 100) / 100);
      world.flags.courtPressure = Math.max(0, pressure - 15);
      events.push(nextEvent(world, { action: 'court_raid', actor: 'system', place: p.place || null, payload: { text: `官府查封${p.name}，日入受损` }, isPublic: true }));
      queuePush?.({ to: 'husband', reason: 'court', facts: { 官府: '查封产业' }, fallback: `官府来人查了${p.name}的账。`, force: true });
    }
    return;
  }

  const [cityName, ct] = target;
  const owner = ct.owner;
  const ownerActor = owner.startsWith('actor_') ? owner.slice(6) : 'husband';
  const f = forceOf(world, ownerActor);
  // 盟友协防（各出四成）
  let allyDef = 0;
  for (const allyId of world.allies?.[ownerActor] || []) {
    const af = world.forces?.[allyId] || (allyId === 'husband' ? world.military : null);
    if (!af) continue;
    allyDef += ((Number(af.army) || 0) + (Number(af.militia) || 0) * 0.6) * 0.4;
  }
  const defensePower = (Number(ct.defense) || 10) * 30 + ((Number(f.army) || 0) + (Number(f.militia) || 0) * 0.6) + (Number(world.infra?.workshop) || 0) * 50 + allyDef;

  if (defensePower >= attackerPower) {
    // 守住
    f.army = Math.max(0, Math.round((Number(f.army) || 0) * 0.9));
    f.morale = Math.max(0, (Number(f.morale) || 50) + 5);
    if (owner === 'wangjia') world.reputation = Math.min(100, (Number(world.reputation) || 50) + 5);
    world.flags.courtPressure = Math.max(0, pressure - 20);
    events.push(nextEvent(world, { action: 'court_repelled', actor: 'system', place: ct.region || null, payload: { text: `朝廷兵马来攻${cityName}，被挡回去` }, isPublic: true }));
    queuePush?.({
      to: ownerActor,
      reason: 'court',
      facts: { 战事: `${cityName}守住了` },
      fallback: `官府派兵来攻${cityName}，被你的人挡了回去。折了些兵马，但城还在。`,
      force: true,
    });
  } else {
    // 城丢
    ct.owner = 'court';
    ct.defense = Math.max(5, Math.round(attackerPower / 40));
    f.army = Math.max(0, Math.round((Number(f.army) || 0) * 0.7));
    f.militia = Math.max(0, Math.round((Number(f.militia) || 0) * 0.8));
    f.morale = Math.max(0, (Number(f.morale) || 50) - 25);
    if (owner === 'wangjia') world.reputation = Math.max(0, (Number(world.reputation) || 50) - 8);
    world.flags.courtPressure = Math.max(0, pressure - 10);
    events.push(nextEvent(world, { action: 'court_take', actor: 'system', place: ct.region || null, payload: { text: `朝廷夺回${cityName}` }, isPublic: true }));
    queuePush?.({
      to: ownerActor,
      reason: 'court',
      facts: { 战事: `${cityName}失守` },
      fallback: `官府大军压境，${cityName}没守住。兵马折了大半，城归了朝廷。`,
      force: true,
    });
  }
}

function runLoanDues(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  for (const pr of world.promises || []) {
    if (!pr || !pr.loan || pr.done) continue;
    const due = Number(pr.due) || 0;
    if (!due || day <= due) continue;
    const borrower = pr.loan.to;
    const name = world.actors?.[borrower]?.name || borrower;
    if (!pr.overdueDay) {
      pr.overdueDay = day;
      world.reputation = Math.max(0, (Number(world.reputation) || 50) - 3);
      events.push(nextEvent(world, { action: 'loan_overdue', actor: borrower, place: world.actors?.[borrower]?.location || null, payload: { text: `${name}借的银子过了期没还` }, isPublic: false }));
      queuePush?.({ to: borrower, reason: 'loan', facts: { 借款: '已逾期' }, fallback: `借的银子到期了还没还——名声会受影响。`, force: true });
      continue;
    }
    if (day - Number(pr.overdueDay) >= 3 && !pr.failed) {
      pr.failed = true;
      addMemory(world, { text: `${name}赖了一笔账没还`, day, about: [borrower], visible: 'private' });
      events.push(nextEvent(world, { action: 'loan_default', actor: borrower, place: null, payload: { text: `${name}赖账` }, isPublic: false }));
      queuePush?.({ to: borrower, reason: 'loan', facts: { 借款: '已赖账' }, fallback: `那笔银子到底没还上，街面上开始有人说了。`, force: true });
    }
    // 逾期 7 天：出借人不再等，直接从她账上扣
    if (day - Number(pr.overdueDay) >= 7 && !pr.done) {
      const owed = round2((Number(pr.loan.amount) || 0) - (Number(pr.repaid) || 0));
      const purse = Number(world.wallets?.[borrower]) || 0;
      const take = Math.min(purse, owed);
      if (take > 0) {
        world.wallets = world.wallets || {};
        world.wallets[borrower] = round2(purse - take);
        const lender = pr.loan.from || 'husband';
        if (lender === 'husband') world.assets.silver = round2((Number(world.assets.silver) || 0) + take);
        else world.wallets[lender] = round2((Number(world.wallets[lender]) || 0) + take);
        pr.repaid = round2((Number(pr.repaid) || 0) + take);
        events.push(nextEvent(world, { action: 'loan_collected', actor: borrower, place: null, payload: { text: `强行扣还${name}${take}两` }, isPublic: false }));
        queuePush?.({ to: borrower, reason: 'loan', facts: { 借款: '被强行扣还' }, fallback: `那笔旧账被人从你账上直接划走了 ${take} 两。`, force: true });
      }
      if ((Number(pr.repaid) || 0) >= (Number(pr.loan.amount) || 0)) {
        pr.done = true;
        pr.doneDay = day;
      }
    }
  }
}

/** 承诺到期：对方真的会找上门来讨说法（同城/同宅才走过去，不跨城瞬移） */
function runPromiseDues(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  for (const pr of world.promises || []) {
    if (!pr || pr.done || pr.loan) continue;
    const due = Number(pr.due) || 0;
    if (!due || due > day || due < day - 1) continue; // 到期当天，或过期一日内
    if (pr.remindedDay === day) continue;
    pr.remindedDay = day;
    const whoId = (Array.isArray(pr.about) ? pr.about : []).find((id) => world.actors?.[id] && !world.actors[id].dead) || null;
    const who = whoId ? world.actors[whoId] : null;
    const name = who?.name || '管事';
    // 上门礼法规制：同城才走，不跨城瞬移；外客访王宅绝不许直闯相公内室闺房！
    let targetLoc = null;
    let inInnerChamber = false;
    try {
      const hus = world.actors?.husband;
      if (who && hus && who.location !== hus.location) {
        const city = (id) => String(world.places?.[id]?.name || '').split('·')[0];
        if (city(who.location) === city(hus.location)) {
          targetLoc = hus.location;
          const husPlace = world.places?.[hus.location];
          const isHusInner = /正房|内室|卧室|闺房|卧房|后院/.test(String(husPlace?.name || ''))
            || (husPlace?.parent && /正房/.test(String(world.places?.[husPlace.parent]?.name || '')));
          if (isHusInner) {
            inInnerChamber = true;
            // 外客只能在议事厅、迎客小厅或朱漆大门候见
            const hall = Object.keys(world.places || {}).find((id) => (id.startsWith('husband_room') || /王宅/.test(String(world.places[id]?.name || ''))) && /议事厅|迎客|中堂|大堂/.test(String(world.places[id]?.name || '')));
            const gate = Object.keys(world.places || {}).find((id) => (id.startsWith('husband_room') || /王宅/.test(String(world.places[id]?.name || ''))) && /大门|门房/.test(String(world.places[id]?.name || '')));
            targetLoc = hall || gate || hus.location;
          }
          moveActor(world, who.id, targetLoc, 'world', '上门讨说法');
        }
      }
    } catch { /* 忽略 */ }
    const overdue = due < day;
    const short = String(pr.text || '').slice(0, 40);
    events.push(nextEvent(world, {
      action: 'promise_due',
      actor: whoId,
      place: world.actors?.[whoId]?.location || null,
      payload: { text: `${name}来问「${short}」${overdue ? '已过期' : '今日到期'}` },
      isPublic: false,
    }));
    const placeName = String(world.places?.[targetLoc]?.name || '');
    const fallbackText = inInnerChamber
      ? `【门房通禀】：“东家，【${name}】在${placeName}候见，说您应下的「${short}」${overdue ? '已过了一日' : '今日到期'}，特来讨个示下。”`
      : `【${name}】：“相公，您应下的「${short}」${overdue ? '已过了一日' : '今日到期'}，可还作数？”`;
    queuePush?.({
      to: 'husband', reason: 'promise', speaker: inInnerChamber ? '门房' : name, type: 'promise', isLetter: false,
      facts: { 承诺: short, 期限: overdue ? '已过一日' : '今日到期', 来人: name, 所在: placeName },
      fallback: fallbackText,
      force: true,
    });
  }
}

/** 差事到期：到日子还没回话，主动给东家递一条期限提醒（只提醒一次） */
export function runTaskDues(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  for (const t of world.tasks || []) {
    if (!t || t.status !== 'doing') continue;
    const due = Number(t.dueDay) || 0;
    if (!due || due > day) continue;
    if (t.remindedDue) continue;
    t.remindedDue = day;
    const name = world.actors?.[t.actorId]?.name || t.name || '管事';
    const short = String(t.what || '').slice(0, 40);
    events.push(nextEvent(world, {
      action: 'task_due', actor: t.actorId || null, place: null,
      payload: { text: `${name}的差事「${short}」到期，尚无回话` }, isPublic: false,
    }));
    queuePush?.({
      to: t.owner || 'husband',
      reason: 'task',
      speaker: name || '办差仆役',
      actorId: t.actorId || null,
      type: 'proactive',
      isLetter: true,
      kind: 'errand',
      source: `差事回禀·${name}`,
      facts: { 差事: short, 办差人: name, 期限: `第${due}日` },
      fallback: `【${name}】：东家，小的办的「${short}」差事已有着落，特来向东家回禀，等东家示下！`,
      force: true,
    });
  }
}

/** 旧诺过期：非借款类承诺，过了到期日 1 天仍没办成，自动作废移出待办（保留备注，商单尾款绝不作废） */
function runPromiseSweep(world, events) {
  const day = Number(world.clock?.day) || 1;
  let expired = 0;
  for (const pr of world.promises || []) {
    if (!pr || pr.done || pr.loan || pr.orderBalance) continue;
    const due = Number(pr.due) || 0;
    if (!due || day <= due + 1) continue;
    pr.done = true;
    pr.doneDay = day;
    pr.expired = true;
    world.notes = Array.isArray(world.notes) ? world.notes : [];
    world.notes.push({ day, hour: world.clock?.hour || 0, text: `旧诺过期：${String(pr.text || '').slice(0, 30)}` });
    expired += 1;
  }
  if (expired > 0) {
    world.notes = world.notes.slice(-60);
    events.push(nextEvent(world, { action: 'promise_expired', actor: 'husband', place: null, payload: { text: `${expired} 条旧诺过了日子，悄悄作废` }, isPublic: false }));
  }
}

/** 商单尾款结算：酒楼/货栈大单，到期席面办妥当日，对方如数结清尾款入公账 */
function runOrderBalances(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  for (const pr of world.promises || []) {
    if (!pr || pr.done || !pr.orderBalance) continue;
    const due = Number(pr.due) || 0;
    if (!due || day < due) continue; // 席面办妥当日结清
    const amount = Number(pr.orderBalance) || 0;
    if (amount <= 0) continue;
    pr.done = true;
    pr.doneDay = day;
    const title = pr.text || '大单尾款结清';
    world.assets = world.assets || {};
    world.assets.silver = Math.round(((Number(world.assets.silver) || 0) + amount) * 100) / 100;
    world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
    world.ledger.push({
      day,
      hour: world.clock?.hour || 0,
      delta: amount,
      title: `${title}入库`,
      category: 'business',
      by: 'husband',
      balance: world.assets.silver,
    });
    events.push(nextEvent(world, { action: 'order_balance_settled', actor: pr.from || 'merchant', place: 'place_44', payload: { text: `${title}，如数结清 ${amount} 两入库` }, isPublic: true }));
    queuePush?.({
      to: 'husband',
      speaker: '运河大酒楼·掌柜',
      place: '运河码头三层大酒楼',
      actorId: 'npc_1794031464988_603',
      placeId: 'place_44',
      isLetter: true,
      reason: 'order_settled',
      facts: { title, amount },
      text: `【运河大酒楼·掌柜】：东家大喜！寿宴席面已圆满办妥，汪总商对天字阁席面赞不绝口，一百一十两尾款已如数结清入库！`,
      fallback: `【运河大酒楼·掌柜】：东家，汪总商尾款一百一十两已如数结清入库！`,
      force: true,
    });
    console.log(`[Ledger] 商单尾款自动结清到账：${title} +${amount}两（现银结余 ${world.assets.silver}两）`);
  }
}

/**
 * 国库与粮仓：钱和粮都有来处、有去处。
 *  收：朝廷占的城按税率上缴
 *  支：官俸（每位在任官）＋军饷（每千兵）＋赈济（灾年）
 *  空：国库见底 → 朝廷只能加税 → 民心崩
 *  粮：秋收入库，灾荒出仓；仓越空，粮价越高
 */

/**
 * 个人经济：每人每天有进项也有开销。
 * 不写台词，只让钱真的在流：有钱的攒、没钱的欠、欠多了会出事。
 */

/**
 * 月例：每月从家里银两给各房发月钱。
 * 给足了她们手头宽裕、怨气消；发不出，她们自己想办法——
 * 这层不写台词，只让"体面钱"真的存在。
 */
/** 中馈月例：每月初一，公中拨银给主母操持内宅 */
function runHouseholdPayday(world, events) {
  const day = Number(world.clock?.day) || 1;
  if (day % 30 !== 0) return;
  world.assets = world.assets && typeof world.assets === 'object' ? world.assets : {};
  const allowance = Number(world.assets.householdAllowance) || 4.0;
  world.assets.householdAllowance = allowance;
  const ar = world.assets.householdArrears = world.assets.householdArrears || { months: 0, owed: 0 };
  const silver = Number(world.assets.silver) || 0;

  const mistresses = Object.values(world.actors || {}).filter((a) => a && !a.dead && a.household);
  if (!mistresses.length) return;

  if (silver >= allowance + Number(ar.owed || 0)) {
    const total = Math.round((allowance + Number(ar.owed || 0)) * 100) / 100;
    world.assets.silver = Math.round((silver - total) * 100) / 100;
    const hadArrears = Number(ar.months) > 0;
    ar.months = 0;
    ar.owed = 0;
    for (const a of mistresses) {
      const rel = a.relations?.husband;
      if (rel) {
        rel.grievance = Math.max(0, Math.round((Number(rel.grievance) || 0) - 5));
        rel.trust = Math.min(100, Math.round((Number(rel.trust) || 50) + (hadArrears ? 3 : 1)));
      }
    }
    events.push(nextEvent(world, {
      action: 'household_payday', actor: 'husband', place: 'husband_room',
      payload: { text: hadArrears ? `公中拨足银两并补齐旧欠，内宅欢欣` : `月初发下公中月例银 ${allowance} 两，内宅井井有条` },
      isPublic: false,
    }));
    return;
  }

  // 发不出：欠
  ar.months = Number(ar.months) + 1;
  ar.owed = Math.round((Number(ar.owed) + allowance) * 100) / 100;
  const g = ar.months >= 3 ? 15 : ar.months === 2 ? 10 : 5;
  for (const a of mistresses) {
    const rel = a.relations?.husband;
    if (rel) {
      rel.grievance = Math.min(100, Math.round((Number(rel.grievance) || 0) + g));
      if (ar.months >= 3) rel.trust = Math.max(0, Math.round((Number(rel.trust) || 50) - 15));
    }
  }
  const text = ar.months >= 3
    ? '公中三月未拨月例，丫鬟告假离府，内宅生计维艰'
    : ar.months === 2
      ? '公中两月未发月钱，下人私下私语家道中落，炭火减半'
      : '公中银两短缺，月例未发，主母暗中典当贴补米面';
  events.push(nextEvent(world, {
    action: 'household_arrears', actor: 'husband', place: 'husband_room',
    payload: { text }, isPublic: ar.months >= 2,
  }));
}

function runAllowances(world, events) {
  const day = Number(world.clock?.day) || 1;
  if (day % 30 !== 0) return;

  // 名分 → 月例
  // 月例按明制家用：长工一年 3~5 两，内眷月钱略高（1 两 ≈ 1.7 石米）
  const ALLOWANCE = [
    { re: /正妻|大娘子/, amount: 1.5 },
    { re: /如夫人|二房|侧室|妾/, amount: 1.0 },
    { re: /通房|贴身丫鬟|丫鬟|丫头/, amount: 0.3 },
  ];
  const OUTSIDER = 0.5;   // 外室（不入府，暗中给）
  const CHILD = 0.1;      // 每个孩子

  let total = 0;
  const lines = [];

  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.id === 'husband') continue;
    const role = String(a.role || '');
    let amount = 0;

    if (a.household) {
      const hit = ALLOWANCE.find((x) => x.re.test(role));
      amount = hit ? hit.amount : 0;
      // 府里孩子：每月 0.2
      if (Array.isArray(a.parents) && a.parents.length) amount += CHILD;
    } else {
      // 外室：已圆房且不是正经内眷
      const intimate = (a.intimacy && a.intimacy.consummated) || Number(a.relations?.husband?.trust) >= 60;
      if (intimate) amount = OUTSIDER;
    }
    if (amount <= 0) continue;

    total += amount;
    lines.push(`${a.name}${amount.toFixed(1)}`);
  }

  if (!lines.length) return;

  world.assets = world.assets || {};
  const silver = Number(world.assets.silver) || 0;

  if (silver >= total) {
    world.assets.silver = Math.round((silver - total) * 100) / 100;
    // 足额：发到个人手里，怨气消一点
    for (const a of Object.values(world.actors || {})) {
      if (!a || a.dead || a.id === 'husband') continue;
      const role = String(a.role || '');
      let amount = 0;
      if (a.household) {
        const hit = ALLOWANCE.find((x) => x.re.test(role));
        amount = hit ? hit.amount : 0;
        if (Array.isArray(a.parents) && a.parents.length) amount += CHILD;
      } else {
        const intimate = (a.intimacy && a.intimacy.consummated) || Number(a.relations?.husband?.trust) >= 60;
        if (intimate) amount = OUTSIDER;
      }
      if (amount <= 0) continue;
      a.money = Math.round(((Number(a.money) || 0) + amount) * 100) / 100;
      const rel = a.relations?.husband;
      if (rel) rel.grievance = Math.max(0, Math.round((Number(rel.grievance) || 0) - 1));
    }
    console.log(`[Allowance] 第${day}日发月例 ${total.toFixed(1)} 两：${lines.join('、')}`);
    events.push(nextEvent(world, {
      action: 'allowance', actor: 'husband', place: 'husband_room',
      payload: { text: `发月例 ${total.toFixed(1)} 两` }, isPublic: false,
    }));
  } else {
    // 发不出：每人怨气 +3，记账
    for (const a of Object.values(world.actors || {})) {
      if (!a || a.dead || a.id === 'husband') continue;
      const rel = a.relations?.husband;
      if (!rel) continue;
      const role = String(a.role || '');
      const inHouse = a.household || (a.intimacy && a.intimacy.consummated);
      if (!inHouse) continue;
      rel.grievance = Math.min(100, Math.round((Number(rel.grievance) || 0) + 3));
    }
    console.log(`[Allowance] 第${day}日银两不足，月例 ${total.toFixed(1)} 两发不出`);
    events.push(nextEvent(world, {
      action: 'allowance_arrears', actor: 'husband', place: 'husband_room',
      payload: { text: `月例发不出，各房皆有怨言` }, isPublic: false,
    }));
  }
}


/**
 * 月事：28 天一轮，行经 4~6 天。
 * 这几天她身子不爽、不愿同房，也怀不上——这不是惩罚，是常识。
 */
function runMenses(world) {
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.gender !== 'female' || !a.menses) continue;
    const age = Number(a.age) || 0;
    // 绝经与幼女不参与月事；残留数据一并清掉
    if (age >= 50 || (age > 0 && age < 14)) {
      delete a.menses;
      a.onPeriod = false;
      continue;
    }
    const m = a.menses;
    m.cycleDay = ((Number(m.cycleDay) || 0) + 1) % (Number(m.cycle) || 28);
    const on = m.cycleDay < (Number(m.periodLen) || 5);
    if (on !== Boolean(m.on)) {
      m.on = on;
      const rel = a.relations?.husband;
      if (rel) {
        if (on) rel.grievance = Math.min(100, Math.round((Number(rel.grievance) || 0) + 1));
      }
      console.log(`[Menses] ${a.name}${on ? '来了月事' : '月事已净'}`);
    }
  }
}

function runPersonalEconomy(world, events) {
  const day = Number(world.clock?.day) || 1;
  let broke = 0;

  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.id === 'husband') continue;
    if (typeof a.money !== 'number') a.money = 1;

    const role = String(a.role || '');
    // ── 进项 ──
    let income = 0.02;                       // 兜底：打零工
    if (/天子/.test(role)) income = 3;
    else if (/宰相|尚书/.test(role)) income = 0.8;
    else if (/知府/.test(role)) income = 0.5;
    else if (/知县|县令/.test(role)) income = 0.35;
    else if (/巡检|都尉|统领|把总/.test(role)) income = 0.25;
    else if (/掌柜|东家/.test(role)) income = 0.4;
    else if (/郎中|大夫/.test(role)) income = 0.2;
    else if (/镖头|镖师/.test(role)) income = 0.15;
    else if (/先生|夫子|教书/.test(role)) income = 0.1;
    else if (/伙计|小二|小厮|跑堂/.test(role)) income = 0.06;
    else if (/丫鬟|丫头|嬷嬷/.test(role)) income = 0.03;
    else if (/绣娘|针线/.test(role)) income = 0.08;
    else if (/农|佃|田/.test(role)) income = 0.05;
    else if (/妇人|寡妇|婆|娘/.test(role)) income = 0.06;

    // 铺子在自家名下的，多分一点（东家分红）
    const mine = (world.assets?.properties || []).find((x) => x && x.owner === a.id);
    if (mine) income += Math.max(0, (Number(mine.incomePerDay) || 0) * 0.4);

    // ── 开销 ──
    let cost = 0.02;                          // 一人一日饭钱
    if (/天子|宰相|尚书|知府/.test(role)) cost = 0.15;
    else if (/知县|掌柜|东家|郎中/.test(role)) cost = 0.08;
    if (day % 30 === 0) cost += 0.1;          // 月租

    a.money = Math.round((a.money + income - cost) * 100) / 100;

    // 欠钱：记账 + 怨气
    if (a.money < 0) {
      a.money = 0;
      a.debt = Math.round(((Number(a.debt) || 0) + (cost - income)) * 100) / 100;
      const rel = a.relations?.husband;
      if (rel) rel.grievance = Math.min(100, Math.round((Number(rel.grievance) || 0) + 1));
      broke += 1;
      if (broke <= 2 && Math.random() < 0.02) {
        events.push(nextEvent(world, {
          action: 'poverty', actor: a.id, place: a.location,
          payload: { text: `${a.name}手头紧，欠了${a.debt}两` }, isPublic: true,
        }));
      }
    }
  }

  if (broke > 0 && day % 10 === 0) {
    console.log(`[Money] 第${day}日：${broke} 人手头见底`);
  }
}

function runTreasury(world, events) {
  const day = Number(world.clock?.day) || 1;
  world.court = world.court || {};
  const tr = world.court.treasury = world.court.treasury || { silver: 1200000, grain: 800, lastIncome: 0, lastExpense: 0 };

  // 国家尺度：朝廷的银库以"国库两"计（民间 1 两 = 国库 100 两）
  const K = 100;
  const proj = computeFiscalProjection(world);
  const grossIncome = proj.grossIncome;
  const salaryPay = proj.salary;
  const defenseBase = proj.defense;
  const riverMaintenance = proj.river;
  const routineExpense = proj.routineExpense;
  const skimRate = proj.skimRate;
  const skim = proj.skim;

  // 真实治国因果后果落地（税负过重推高民怨、克扣河工易致决堤、开海无军费遭海盗）
  applyDailyFiscalConsequences(world, proj, events);

  tr.silver = Math.round(((Number(tr.silver) || 0) + grossIncome - skim - routineExpense) * 100) / 100;
  tr.lastIncome = grossIncome;
  tr.lastExpense = Math.round((routineExpense + skim) * 100) / 100;
  tr.detail = {
    cityTax: proj.cityTax,
    tradeTax: proj.tradeTax,
    tariff: proj.tariff,
    saltTax: proj.saltTax,
    salary: salaryPay,
    defense: defenseBase,
    river: riverMaintenance,
    skim,
    skimRate,
  };

  // 贪墨：截留的一部分进了官员自己的口袋（国库漏多少，官就肥多少）
  try {
    const holders = Object.values(world.court?.offices || {})
      .filter((o) => o && o.holder && !o.vacant)
      .map((o) => world.actors?.[o.holder])
      .filter((a) => a && !a.dead);
    if (skim > 0 && holders.length) {
      // 国库两 → 民间两要除以 K，否则九品小官比开酒楼的相公还富
      const each = Math.round(((skim * 0.3 / K) / holders.length) * 100) / 100;
      for (const a of holders) a.money = Math.round(((Number(a.money) || 0) + each) * 100) / 100;
      tr.detail.skimToOfficials = Math.round(skim * 0.3 * 100) / 100;
      tr.detail.skimToOfficialsCivil = Math.round(each * holders.length * 100) / 100;
    }
  } catch { /* 忽略 */ }

  // 赈灾：地方与户部报灾索款 15 万两起，层层漂没七成半，实发不足三成
  try {
    const disasters = (events || []).filter((e) => e && e.action === 'disaster').length;
    if (disasters > 0) {
      const reliefDemand = disasters * 150000;

      if (Number(tr.silver) >= reliefDemand) {
        tr.silver = Math.round((Number(tr.silver) - reliefDemand) * 100) / 100;
        tr.lastExpense = Math.round((Number(tr.lastExpense) + reliefDemand) * 100) / 100;
        tr.detail.relief = reliefDemand;

        // 赈灾漂没率随考成法动态变化（旧制 75%，推行考成法肃贪后骤降至 12%）
        const skimmedRelief = reliefDemand * (proj.reliefGraftRate ?? 0.75);
        const holders = Object.values(world.court?.offices || {})
          .filter((o) => o && o.holder && !o.vacant)
          .map((o) => world.actors?.[o.holder])
          .filter((a) => a && !a.dead);
        if (holders.length) {
          const eachGraft = Math.round(((skimmedRelief / K) / holders.length) * 100) / 100;
          for (const a of holders) a.money = Math.round(((Number(a.money) || 0) + eachGraft) * 100) / 100;
          tr.detail.disasterGraftToOfficials = Math.round(skimmedRelief * 100) / 100;
          tr.detail.disasterGraftCivil = Math.round(eachGraft * holders.length * 100) / 100;
        }

        // 拨了巨款，可实发不足三成：灾民仍不稳
        for (const ct of Object.values(world.cities || {})) {
          if (ct) ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 1);
        }
        events.push(nextEvent(world, {
          action: 'relief_corrupt', actor: 'court', place: null,
          payload: { text: `朝廷拨下 ${reliefDemand} 两赈灾银，巨款层层漂没入私囊，实发不足三成` },
          isPublic: true,
        }));
      } else {
        // 国库拨不出：归零、暴烈加派、民变四起
        tr.silver = 0;
        tr.detail.relief = 0;
        world.flags = world.flags || {};
        world.flags.courtPressure = Math.min(100, (Number(world.flags.courtPressure) || 0) + 15);
        for (const ct of Object.values(world.cities || {})) {
          if (!ct) continue;
          ct.tax = Math.min(50, (Number.isFinite(Number(ct.tax)) ? Number(ct.tax) : 10) + 3);
          ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 8);
        }
        events.push(nextEvent(world, {
          action: 'relief_short', actor: 'court', place: null,
          payload: { text: '国库告罄无法拨出赈款，流民啸聚冲击官府，朝廷下旨强征加派' },
          isPublic: true,
        }));
      }
    }
  } catch (err) {
    console.warn('[Treasury] 赈灾结算异常:', err.message);
  }

  // 国库见底：加税或欠俸
  if (tr.silver < 0) {
    tr.silver = 0;
    world.flags = world.flags || {};
    world.flags.courtBankrupt = (Number(world.flags.courtBankrupt) || 0) + 1;
    for (const ct of Object.values(world.cities || {})) {
      if (!ct) continue;
      ct.tax = Math.min(50, (Number.isFinite(Number(ct.tax)) ? Number(ct.tax) : 10) + 2);
      ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 2);
    }
    events.push(nextEvent(world, { action: 'treasury_empty', actor: 'court', place: null, payload: { text: '国库告罄，朝廷加征' }, isPublic: true }));
  }

  // 欠俸：国库长期不足，官府只能加派、贪腐更狠
  if (tr.silver < 300000) {
    world.flags = world.flags || {};
    world.flags.courtPressure = Math.min(100, (Number(world.flags.courtPressure) || 0) + 2);
    if (day % 7 === 0) {
      events.push(nextEvent(world, { action: 'arrears', actor: 'court', place: null, payload: { text: '官俸拖欠，衙门加派捐税' }, isPublic: true }));
    }
  }

  // 秋收入仓（每 30 天一次），灾荒出仓
  if (day % 360 === 240) {
    // 秋粮折银：陈粮卖一部分换现银（丰年多、荒年少）
    const grainNow = Number(tr.grain) || 0;
    const grainToSilver = Math.round(Math.min(200, grainNow * 0.1) * 0.3 * K * 100) / 100;
    if (grainToSilver > 0) {
      tr.silver = Math.round(((Number(tr.silver) || 0) + grainToSilver) * 100) / 100;
      tr.grain = Math.max(0, grainNow - Math.round(grainNow * 0.1));
      events.push(nextEvent(world, { action: 'grain_sale', actor: 'court', place: null, payload: { text: `秋粮折银 ${grainToSilver} 两` }, isPublic: true }));
    }
    tr.grain = Math.min(3000, (Number(tr.grain) || 0) + 600);
    events.push(nextEvent(world, { action: 'harvest', actor: 'court', place: null, payload: { text: '秋收入仓' }, isPublic: true }));
  }
  const disasters = (events || []).filter((e) => e?.action === 'disaster').length;
  if (disasters > 0 && Number(tr.grain) > 0) {
    const give = Math.min(Number(tr.grain), disasters * 120);
    tr.grain = Number(tr.grain) - give;
    for (const ct of Object.values(world.cities || {})) {
      if (!ct) continue;
      ct.unrest = Math.max(0, (Number(ct.unrest) || 0) - 3);
    }
    events.push(nextEvent(world, { action: 'relief_grain', actor: 'court', place: null, payload: { text: `开仓放粮 ${give} 石` }, isPublic: true }));
  }

  // 仓越空，粮价越高
  const stock = Number(tr.grain) || 0;
  const pressure = stock < 200 ? 1.25 : stock < 500 ? 1.1 : stock > 1500 ? 0.95 : 1;
  world.flags = world.flags || {};
  world.flags.grainPressure = pressure;
}

/** 外交：邻国有自己的算盘 */
function runForeign(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  const f = world.foreign || {};
  const list = Object.values(f).filter(Boolean);
  if (!list.length) return;
  for (const n of list) {
    n.relation = Math.max(0, Math.min(100, (Number(n.relation) || 50) + (Math.random() < 0.5 ? -1 : 1)));
  }
  // 边患：关系差的国家会来抢边城
  if (day % 3 === 0) {
    const foe = list.filter((n) => (Number(n.relation) || 50) < 40).sort((a, b) => a.relation - b.relation)[0];
    if (foe && Math.random() < 0.5) {
      const cities = Object.values(world.cities || {}).filter(Boolean);
      const edge = cities[Math.floor(Math.random() * cities.length)];
      if (edge) {
        const loss = Math.round((Number(edge.wealth) || 30) * 0.08 * 100) / 100;
        edge.wealth = Math.max(0, Math.round(((Number(edge.wealth) || 30) - loss) * 100) / 100);
        edge.unrest = Math.min(100, (Number(edge.unrest) || 0) + 5);
        events.push(nextEvent(world, { action: 'border_raid', actor: 'court', place: edge.region || null, payload: { text: `${foe.name}犯边，${edge.name}被掠` }, isPublic: true }));
        queuePush?.({ to: 'husband', reason: 'court', facts: { 边患: foe.name }, fallback: `${foe.name}犯边，${edge.name}被抢了。`, force: true });
      }
    }
  }
  // 使节：每 20 天可能来一个
  if (day % 20 === 0 && !world.envoy) {
    const who = list[Math.floor(Math.random() * list.length)];
    const demands = ['纳贡', '通商', '和亲', '借道'];
    const demand = demands[Math.floor(Math.random() * demands.length)];
    world.envoy = { from: who.id, name: who.name, demand, arriveDay: day + 1, decided: false };
    events.push(nextEvent(world, { action: 'envoy', actor: 'court', place: null, payload: { text: `${who.name}遣使，求${demand}` }, isPublic: true }));
    queuePush?.({ to: 'husband', reason: 'court', facts: { 使节: who.name }, fallback: `${who.name}的使节到了，说是要${demand}。`, force: true });
  }
}

/**
 * 朝廷围剿：通缉高、占城多，朝廷就会真的派兵来。
 * 这是"造反"的另一半——你占了城，朝廷不会装看不见。
 */
function runImperialCrackdown(world, events, queuePush) {
  const day = Number(world.clock?.day) || 1;
  world.flags = world.flags || {};
  const wanted = Number(world.flags.wanted) || 0;
  const pressure = Number(world.flags.courtPressure) || 0;
  const myCities = Object.entries(world.cities || {}).filter(([, c]) => c && c.owner === 'wangjia');
  const threat = wanted * 20 + pressure + myCities.length * 15;

  // 已经在路上的朝廷兵马
  if (world.imperialArmy) {
    const ia = world.imperialArmy;
    if (day < Number(ia.arriveDay || 0)) return;
    const ct = world.cities?.[ia.target];
    if (!ct) { world.imperialArmy = null; return; }
    const mil = world.military || {};
    const gar = Number(world.garrisons?.[ia.target]) || 0;
    const ours = (Number(mil.army) || 0) + (Number(mil.militia) || 0) * 0.6 + gar;
    const oursPower = ours * (1 + (Number(mil.morale) || 0) / 200) * (1 + (Number(mil.quality) || 0) / 200);
    const theirPower = ia.count * (1 + Math.random() * 0.2);
    if (oursPower > theirPower) {
      world.flags.wanted = Math.max(0, wanted - 1);
      world.flags.courtPressure = Math.max(0, pressure - 20);
      mil.morale = Math.min(100, (Number(mil.morale) || 50) + 5);
      events.push(nextEvent(world, { action: 'defend_win', actor: 'husband', place: ct.region || null, payload: { text: `击退朝廷${ia.count}兵马` }, isPublic: true }));
      queuePush?.({ to: 'husband', reason: 'court', facts: { 官军: '已退' }, fallback: `官军${ia.count}人来攻${ia.target}，被你打退了。`, force: true });
    } else {
      ct.owner = 'court';
      world.flags.wanted = wanted + 1;
      mil.army = Math.max(0, Math.round((Number(mil.army) || 0) * 0.7));
      mil.morale = Math.max(0, (Number(mil.morale) || 50) - 15);
      world.garrisons = world.garrisons || {};
      world.garrisons[ia.target] = 0;
      events.push(nextEvent(world, { action: 'defend_lose', actor: 'husband', place: ct.region || null, payload: { text: `${ia.target}被官军夺回` }, isPublic: true }));
      queuePush?.({ to: 'husband', reason: 'court', facts: { 官军: '城破' }, fallback: `官军破了${ia.target}，你的兵折了大半。`, force: true });
    }
    world.imperialArmy = null;
    return;
  }

  if (threat < 60) return;
  if (Math.random() > Math.min(0.6, threat / 200)) return;
  const target = myCities.length ? myCities[0][0] : '临江府';
  const count = 40 + Math.round(threat * 0.8);
  world.imperialArmy = { count, target, arriveDay: day + 2 };
  events.push(nextEvent(world, { action: 'imperial_march', actor: 'court', place: null, payload: { text: `朝廷点${count}兵马来剿` }, isPublic: true }));
  queuePush?.({ to: 'husband', reason: 'court', facts: { 官军: '将至' }, fallback: `朝廷点了${count}兵马，两日后到${target}。`, force: true });
}

/** 行军到达：把兵驻进目标城 */
function runMarches(world, events) {
  const day = Number(world.clock?.day) || 1;
  if (!Array.isArray(world.marches) || !world.marches.length) return;
  world.garrisons = world.garrisons && typeof world.garrisons === 'object' ? world.garrisons : {};
  world.marches = world.marches.filter((m) => {
    if (!m) return false;
    if (day < Number(m.arriveDay || 0)) return true;
    world.garrisons[m.to] = (Number(world.garrisons[m.to]) || 0) + (Number(m.count) || 0);
    events.push(nextEvent(world, { action: 'march_in', actor: 'husband', place: null, payload: { text: `${m.count}兵抵${m.to}` }, isPublic: true }));
    return false;
  });
}

/** 山贼流寇：民心乱的城，会被抢。有兵才有太平。 */
function runBandits(world, events) {
  const day = Number(world.clock?.day) || 1;
  if (day % 2 !== 0) return; // 隔日可能出事
  const cities = Object.values(world.cities || {}).filter(Boolean);
  if (!cities.length) return;
  const hot = cities.filter((c) => (Number(c.unrest) || 0) >= 45);
  if (!hot.length) return;
  if (Math.random() > 0.35) return;
  const ct = hot[Math.floor(Math.random() * hot.length)];
  const mine = ct.owner === 'wangjia';
  const mil = world.military || {};
  const guards = mine ? ((Number(mil.army) || 0) + (Number(mil.militia) || 0) + (Number(mil.guards) || 0)) : 0;
  const defense = (Number(ct.defense) || 10) * 12 + guards;
  const raiders = 20 + Math.floor(Math.random() * 60);
  if (defense >= raiders * 4) {
    if (mine && guards > 0) {
      world.military.morale = Math.max(0, (Number(world.military.morale) || 50) - 2);
      world.military.supplies = Math.max(0, (Number(world.military.supplies) || 0) - 2);
      events.push(nextEvent(world, { action: 'repelled', actor: 'husband', place: null, payload: { text: `${ct.name}击退一股流寇` }, isPublic: true }));
    }
    return;
  }
  const loss = Math.round((Number(ct.wealth) || 30) * (mine ? 0.12 : 0.06) * 100) / 100;
  ct.wealth = Math.max(0, Math.round(((Number(ct.wealth) || 30) - loss) * 100) / 100);
  ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 6);
  events.push(nextEvent(world, { action: 'bandits', actor: 'system', place: ct.region || null, payload: { text: `${ct.name}遭流寇劫掠，损${loss}两` }, isPublic: true }));
  if (mine) {
    world.military = world.military || {};
    world.military.morale = Math.max(0, (Number(world.military.morale) || 50) - 8);
    world.military.army = Math.max(0, Math.round((Number(world.military.army) || 0) * 0.92));
  }
}

/** 读书与科举：学识靠读，功名靠考 */
function runStudy(world, events) {
  const day = Number(world.clock?.day) || 1;
  const hasAcademy = Boolean(world.places?.academy);
  if (!hasAcademy) return;
  // 每天有几个年轻人去书院：不然永远没人读书，科举就是空的
  const youths = Object.values(world.actors || {}).filter(
    (a) => a && !a.dead && a.id !== 'husband' && !a.playerControlled && !a.jailed
      && !/(知府|知县|尚书|宰相|天子|巡抚|统领|老鸨|帮主)/.test(String(a.role || ''))
      && (Number(a.study) || 0) < 95,
  );
  if (youths.length) {
    const go = youths.slice(0, 3);
    for (const a of go) {
      if (a.location !== 'academy') moveActor(world, a.id, 'academy', 'world', '上学');
    }
  }
  // 在书院的人，学识每天长一点
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.id === 'husband') continue;
    if (a.location !== 'academy') continue;
    const cur = Number(a.study) || 0;
    a.study = Math.min(100, Math.round((cur + 0.6) * 10) / 10);
  }
  // 每 90 天乡试：学识最高的几个人里有中的
  if (day % 90 !== 0) return;
  const candidates = Object.values(world.actors || {})
    .filter((a) => a && !a.dead && (Number(a.study) || 0) >= 30)
    .sort((a, b) => (Number(b.study) || 0) - (Number(a.study) || 0))
    .slice(0, 5);
  if (!candidates.length) return;
  const winner = candidates[0];
  const cur = String(winner.rank || '');
  const next = !cur ? '秀才' : cur === '秀才' ? '举人' : cur === '举人' ? '进士' : '进士';
  winner.rank = next;
  winner.role = `${next}·${String(winner.role || '读书人').replace(/^(秀才|举人|进士)·?/, '')}`;
  const rel = winner.relations?.husband || { trust: 30, desire: 0, fear: 0, grievance: 0 };
  rel.trust = Math.min(100, (Number(rel.trust) || 30) + 8);
  winner.relations = winner.relations || {};
  winner.relations.husband = rel;
  events.push(nextEvent(world, { action: 'exam', actor: winner.id, place: 'academy', payload: { text: `${winner.name}中${next}` }, isPublic: true }));
}

/** 节庆：每月初一十五庙会，香火旺、街面热闹 */
function runFestivals(world, events) {
  const day = Number(world.clock?.day) || 1;
  if (day % 15 !== 0) return;
  const tpl = world.places?.temple;
  for (const ct of Object.values(world.cities || {})) {
    if (!ct) continue;
    ct.price = Math.min(300, Math.round((Number(ct.price) || 100) * 1.04));
    ct.unrest = Math.max(0, (Number(ct.unrest) || 0) - 2);
  }
  events.push(nextEvent(world, { action: 'festival', actor: 'monk', place: tpl ? 'temple' : null, payload: { text: '初一庙会，城隍庙前摆满摊子' }, isPublic: true }));
  const monkA = world.actors?.monk;
  if (monkA) {
    const rel = monkA.relations?.husband || { trust: 28, grievance: 0 };
    rel.trust = Math.min(100, (Number(rel.trust) || 28) + 1);
    monkA.relations = monkA.relations || {};
    monkA.relations.husband = rel;
  }
}

/** 行会：同行抽成、会首说话有分量 */
function runGuilds(world, events) {
  world.guilds = world.guilds || {};
  for (const g of Object.values(world.guilds)) {
    if (!g) continue;
    let head = world.actors?.[g.head];
    if (!head && g.headName) {
      head = Object.values(world.actors || {}).find((a) => a && a.name === g.headName);
      if (head) g.head = head.id;
    }
    if (head) {
      const rel = head.relations?.husband || {};
      // 会首对相公越亲近，行会对他的铺子越客气
      g.attitude = (Number(rel.trust) || 30) >= 50 ? 'friendly' : (Number(rel.grievance) || 0) >= 30 ? 'hostile' : 'neutral';
    }
    g.power = Math.max(0, Math.min(100, (Number(g.power) || 30) + (g.attitude === 'friendly' ? 0 : 0.2)));
  }
  // 茶行每月抽一次：茶坊日入的 dues% 归茶行
  const day = Number(world.clock?.day) || 1;
  if (day % 30 !== 0) return;
  for (const g of Object.values(world.guilds)) {
    if (!g) continue;
    const props = (world.assets?.properties || []).filter((p) => p && new RegExp(String(g.name).replace('行', '')).test(String(p.name || '')));
    if (!props.length) continue;
    const dues = props.reduce((s, p) => s + (Number(p.incomePerDay) || 0) * (Number(g.dues) || 3) / 100, 0);
    if (dues <= 0) continue;
    world.assets.silver = round2(Math.max(0, (Number(world.assets.silver) || 0) - dues));
    events.push(nextEvent(world, { action: 'guild_dues', actor: g.head, place: null, payload: { text: `${g.name}抽成 ${dues.toFixed(2)} 两` }, isPublic: false }));
  }
}

function consumeSupplies(world) {
  const mil = world.military;
  if (!mil) return;
  const need = Math.ceil(((Number(mil.army) || 0) + (Number(mil.militia) || 0) * 0.5) / 100);
  if (need <= 0) return;
  const have = Number(mil.supplies) || 0;
  if (have >= need) {
    mil.supplies = have - need;
  } else {
    mil.supplies = 0;
    mil.morale = Math.max(0, (Number(mil.morale) || 0) - 5);
  }
}

function recordHistory(world) {
  const day = Number(world.clock?.day) || 1;
  world.history = Array.isArray(world.history) ? world.history : [];
  if (world.history.some((h) => h && h.day === day)) return;
  const cities = Object.values(world.cities || {}).filter(Boolean);
  const unrest = cities.length ? Math.round(cities.reduce((a, c) => a + (Number(c.unrest) || 0), 0) / cities.length) : 0;
  const price = cities.length ? Math.round(cities.reduce((a, c) => a + (Number(c.price) || 100), 0) / cities.length) : 100;
  world.history.push({
    day,
    unrest,
    price,
    treasury: Math.round(Number(world.court?.treasury?.silver) || 0),
    grain: Math.round(Number(world.court?.treasury?.grain) || 0),
    silver: Math.round(Number(world.assets?.silver) || 0),
  });
  if (world.history.length > 40) world.history = world.history.slice(-40);
}

function onNewDay(world, events) {
  try { recordHistory(world); } catch (e) { /* 忽略 */ }
  try {
    const spread = spreadRumors(world);
    if (spread.length) console.log(`[Rumor] 传开 ${spread.length} 次`);
  } catch (err) {
    console.warn('[Rumor] 扩散失败：', err.message);
  }
  try {
    runGuilds(world, events);
  } catch (err) {
    console.warn('[Guild] 行会结算失败：', err.message);
  }
  try {
    runStudy(world, events);
    runFestivals(world, events);
  } catch (err) {
    console.warn('[Study] 读书节庆失败：', err.message);
  }
  try {
    runBandits(world, events);
  } catch (err) {
    console.warn('[Bandit] 流寇失败：', err.message);
  }
  try {
    runMarches(world, events);
  } catch (err) {
    console.warn('[March] 行军失败：', err.message);
  }
  try {
    runImperialCrackdown(world, events, (o) => queueProactive(world, { type: 'court', ...o }));
  } catch (err) {
    console.warn('[Court] 围剿失败：', err.message);
  }
  try {
    runForeign(world, events, (o) => queueProactive(world, { type: 'court', ...o }));
  } catch (err) {
    console.warn('[Foreign] 外交失败：', err.message);
  }
  try {
    runMemorials(world, events);
  } catch (err) {
    console.warn('[Court] 折子失败：', err.message);
  }
  try {
    runAppointments(world, events);
  } catch (err) {
    console.warn('[Court] 补缺失败：', err.message);
  }
  try {
    runLifecycle(world, events, (o) => queueProactive(world, { type: 'life', ...o }));
  } catch (err) {
    console.warn('[Life] 生老病死失败：', err.message);
  }
  consumeSupplies(world);

  // 地方经济先跑：灾荒、税赋、民心都在这里生成，国库必须看得到当天的灾
  try {
    runLocalEconomy(world, events);
  } catch (err) {
    console.warn('[Econ] 地方经济结算失败：', err.message);
  }

  try {
    runTreasury(world, events);
  } catch (err) {
    console.warn('[Treasury] 国库结算失败：', err.message);
  }

  // 军需：发饷、吃粮、欠饷逃兵（势力表里的兵）
  try {
    setWarEventSink((w, ev) => {
      try { events.push(nextEvent(w, ev)); } catch { /* 忽略 */ }
    });
    runMilitaryDay(world, events);
    // 每月初一放饷；发不出就是欠饷，欠久了会逃兵、哗变
    for (const ev of runPayday(world, events)) {
      try { events.push(nextEvent(world, ev)); } catch { /* 忽略 */ }
    }
    // 每月初一：官职俸银（相公名下的团练使等差遣，按月给俸，进流水）
    try {
      const dayNow = Number(world.clock?.day) || 1;
      if (dayNow % 30 === 0 && world.assets && Number(world.flags?.lastStipendDay) !== dayNow) {
        world.flags = world.flags || {};
        world.flags.lastStipendDay = dayNow;
        const pays = { tuanlian: 3, shoubei: 6, dusi: 10, canjiang: 16, fuzongbing: 24, zongbing: 36, tiduzongbing: 50 };
        let total = 0;
        const titles = [];
        for (const [key, o] of Object.entries(world.court?.offices || {})) {
          if (!o || o.vacant || String(o.holder) !== 'husband') continue;
          total += Number(pays[key]) || 1.5;
          titles.push(o.title || key);
        }
        if (total > 0) {
          total = Math.round(total * 100) / 100;
          world.assets.silver = Math.round((Number(world.assets.silver) || 0) * 100 + total * 100) / 100;
          world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
          world.ledger.push({
            day: dayNow, hour: Number(world.clock?.hour) || 0, delta: total,
            title: `${titles.join('、')}俸银`, by: 'husband', balance: world.assets.silver, category: '俸银',
          });
          events.push(nextEvent(world, {
            action: 'stipend', actor: 'husband', place: null,
            payload: { text: `官府送来${titles.join('、')}俸银 ${total} 两` },
          }));
        }
      }
    } catch { /* 忽略 */ }
  } catch (err) {
    console.warn('[Army] 军需结算失败：', err.message);
  }

  // 大事化成市井风闻：打仗、破城、灾荒、民变，都会被人传
  try {
    for (const ev of (events || [])) {
      const act = String(ev?.action || '');
      if (!['city_taken', 'siege_failed', 'warlord_spawn', 'revolt', 'disaster', 'treasury_empty', 'relief_short'].includes(act)) continue;
      const text = String(ev?.payload?.text || '').slice(0, 40);
      if (text) addRumor(world, { text, about: [], tone: act === 'city_taken' ? -1 : 0, weight: 4 });
    }
  } catch { /* 忽略 */ }

  // 每日：落脚（来了三天的人，自己在城里安身）
  try {
    for (const ev of settleMigrants(world, events, nextEvent)) {
      events.push(nextEvent(world, ev));
    }
  } catch (err) {
    console.warn('[Migrate] 落脚失败：', err.message);
  }

  // 每月：全天下匪患（民怨地方自生，官府能剿则剿，剿不了就坐大）
  try {
    maybeSpawnBandits(world, events, nextEvent);
    runBanditEcosystem(world, events, nextEvent);
  } catch (err) {
    console.warn('[Bandit] 匪患推演失败：', err.message);
  }

  // 每月：人口流动（灾荒逃难、招工投奔、商旅往来、投亲嫁娶——由事出人，不按配额）
  try {
    runMigration(world, nextEvent, events);
  } catch (err) {
    console.warn('[Migrate] 人口流动失败：', err.message);
  }

  // 每日：空间体检（清串模板房间、补经营场所与衙署、把流动小贩请回街）
  // 放在日结里，是因为日结必然会把世界落盘，改动能真正写进去
  try {
    const a = pruneForeignRooms(world);
    const b = settleItinerants(world);
    const c = buildPremises(world);
    const d = buildCourts(world);
    if (a || b || c || d) console.log(`[Spaces] 日结体检：清 ${a}｜小贩归位 ${b}｜经营 ${c}｜衙署 ${d}`);
  } catch (err) {
    console.warn('[Spaces] 空间体检失败：', err.message);
  }

  // 每月初一：中馈月例（公中拨银给主母操持内宅）
  try {
    runHouseholdPayday(world, events);
  } catch (err) {
    console.warn('[Household] 中馈结算失败：', err.message);
  }

  // 每月：士林清议、宗族走动（都只说事实，不写台词）
  try {
    runGentlemenTalk(world, events, nextEvent);
    runClanVisits(world, events, nextEvent);
  } catch (err) {
    console.warn('[Society] 清议/宗族结算失败：', err.message);
  }

  // 岁时：长岁、及冠、衰朽（每 30 日一次）
  try {
    runAging(world, events, nextEvent);
  } catch (err) {
    console.warn('[Aging] 岁月结算失败：', err.message);
  }

  // 物价：指数每日回归，再被灾荒、战事、丰收冲击
  try {
    ensureMarket(world);
    driftMarket(world);
    const shocks = {};
    const todayEvents = events || [];
    const disasters = todayEvents.filter((e) => e && e.action === 'disaster').length;
    const wars = todayEvents.filter((e) => e && ['city_taken', 'siege_failed', 'warlord_spawn'].includes(e.action)).length;
    const harvest = todayEvents.filter((e) => e && e.action === 'harvest').length;
    if (disasters) { shocks.grain = 1 + 0.25 * disasters; shocks.herb = 1 + 0.15 * disasters; }
    if (wars) { shocks.grain = (shocks.grain || 1) * (1 + 0.1 * wars); shocks.iron = 1 + 0.15 * wars; }
    if (harvest) { shocks.grain = 0.85; }
    if (Object.keys(shocks).length) bumpMarket(world, shocks);
    // 灾后疫病
    maybeOutbreak(world, todayEvents, nextEvent);
  } catch (err) {
    console.warn('[Market] 物价结算失败：', err.message);
  }

  // 枭雄自生：民怨高的城会有人竖旗（规则触发，不写剧本）
  try {
    const wl = maybeSpawnWarlord(world, (w, ev) => {
      try { events.push(nextEvent(w, ev)); } catch { /* 忽略 */ }
    });
    if (wl) console.log('[Warlord]', wl);
  } catch (err) {
    console.warn('[Warlord] 枭雄自生失败：', err.message);
  }

  // 产业产粮：米粮/粮栈类产业每天攒粮，可调去军仓
  try {
    for (const p of (world.assets?.properties || [])) {
      if (!p || !/粮|米|栈/.test(String(p.name || ''))) continue;
      if (!/正常营业|已开张/.test(String(p.status || ''))) continue;
      p.grainStock = Math.round((Number(p.grainStock) || 0) + (Number(p.incomePerDay) || 0) * 2 * 10) / 10;
    }
  } catch { /* 忽略 */ }

  // 每 7 日：无人指挥的势力自己动
  // 有天道时由 server 侧跑 LLM 推演（flags.strategyByLLM 标记），这里只做兜底，绝不双跑
  try {
    const day = Number(world.clock?.day) || 1;
    if (day % 7 === 0 && !world.flags?.strategyByLLM) {
      npcStrategyTurn(world, events, (w, ev) => {
        try { events.push(nextEvent(w, ev)); } catch { /* 忽略 */ }
      });
    }
  } catch (err) {
    console.warn('[Strategy] 天下推演失败：', err.message);
  }
  try {
    runMenses(world);
    runPersonalEconomy(world, events);
    runAllowances(world, events);
  } catch (err) {
    console.warn('[Treasury] 人口与月例结算失败：', err.message);
  }
  try {
    runLoanDues(world, events, (o) => queueProactive(world, { type: 'loan', ...o }));
  } catch (err) {
    console.warn('[Loan] 借还款结算失败：', err.message);
  }
  try {
    runPromiseDues(world, events, (o) => queueProactive(world, { type: 'promise', ...o }));
  } catch (err) {
    console.warn('[Promise] 到期上门失败：', err.message);
  }
  try {
    runTaskDues(world, events, (o) => queueProactive(world, { type: 'task', ...o }));
  } catch (err) {
    console.warn('[Task] 差事到期提醒失败：', err.message);
  }
  try {
    runPromiseSweep(world, events);
  } catch (err) {
    console.warn('[Promise] 过期清扫失败：', err.message);
  }
  try {
    runOrderBalances(world, events, (o) => queueProactive(world, { type: 'order_balance', ...o }));
  } catch (err) {
    console.warn('[OrderBalance] 商单尾款结算失败：', err.message);
  }
  try {
    runCourtReaction(world, events, (o) => queueProactive(world, { type: 'court', ...o }));
  } catch (err) {
    console.warn('[Court] 朝堂反应失败：', err.message);
  }
  try {
    markCourtDecree(world);
  } catch (err) {
    console.warn('[Court] 朝议标记失败：', err.message);
  }
  // 气是会消的：每天自动消退 1 点（被人一再冷落才会积住）
  for (const a of Object.values(world.actors || {})) {
    const g = a?.relations?.husband?.grievance;
    if (typeof g === 'number' && g > 0) {
      a.relations.husband.grievance = Math.max(0, Math.round((g - 1) * 10) / 10);
    }
  }

  // 各人的产业各人收：有掌柜归掌柜，没掌柜才进公账
  world.wallets = world.wallets && typeof world.wallets === "object" ? world.wallets : {};
  let income = 0;
  for (const p of world.assets.properties || []) {
    const gain = calculateDailyIncome(world, p);
    // 工钱：每人每日 0.12 两，从掌柜/东家账上扣；扣不出就有人辞工
    const staff = Number(p.staff) || 0;
    if (staff > 0) {
      const wage = Math.round(staff * 0.015 * 100) / 100;  // 长工日钱：月钱约 0.45 两
      const payer = (p.keeper && p.keeper !== 'husband' && world.actors?.[p.keeper]) ? p.keeper : 'husband';
      const purse = payer === 'husband' ? (Number(world.assets.silver) || 0) : (Number(world.wallets?.[payer]) || 0);
      if (purse >= wage) {
        if (payer === 'husband') world.assets.silver = round2(purse - wage);
        else world.wallets[payer] = round2(purse - wage);
      } else {
        p.staff = Math.max(0, staff - 1);
        p.morale = Math.max(0, (Number(p.morale) || 50) - 8);
        console.log(`[Wage] ${p.name}发不出工钱，走了一个人（剩 ${p.staff}）`);
      }
    }
    if (!(gain > 0)) continue;
    const keeper = String(p.keeper || "");
    if (keeper && keeper !== "husband" && world.actors?.[keeper]) {
      world.wallets[keeper] = round2((Number(world.wallets[keeper]) || 0) + gain);
    } else {
      income += gain;
    }
  }
  if (income > 0) {
    world.assets.silver = round2((world.assets.silver || 0) + income);
    events.push(
      nextEvent(world, {
        action: 'settle',
        place: 'tea_house',
        payload: { income, silver: world.assets.silver },
        isPublic: false,
      }),
    );
  }
}

/** NPC 按日程移动（只改位置，不产生噪音事件）*/
function markNpcArcs(world) {
  const day = Number(world.clock?.day) || 1;
  world.npcArcs = world.npcArcs || {};
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.id === 'husband') continue;
    if (a.servant && !a.name) continue;
    // 世界里每个活人都有自己的事，不再只挑"局中人"
    if (!a.role && !a.schedule?.length) continue;
    const arc = world.npcArcs[a.id] || {};
    if (arc.pendingStep) continue;
    const lastDay = Number(arc.day) || 0;
    if (lastDay && day - lastDay < 3) continue;
    arc.stage = (Number(arc.stage) || 0) + 1;
    arc.pendingStep = true;
    arc.day = day;
    world.npcArcs[a.id] = arc;
  }
}

function ensureActivity(world) {
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || a.id === 'husband') continue;
    if (a.activity?.text) continue;
    const role = String(a.role || '');
    let text = '忙着手里的事';
    if (/知府|知县/.test(role)) text = '坐堂理事，批折子';
    else if (/尚书|宰相/.test(role)) text = '在衙门里议事';
    else if (/天子/.test(role)) text = '在宫里听政';
    else if (/掌柜|东家|老板娘/.test(role)) text = '守着铺子看账';
    else if (/工头|匠/.test(role)) text = '在工地上盯活';
    else if (/行商|商/.test(role)) text = '在外头跑买卖';
    else if (/伙计|跑堂/.test(role)) text = '招呼客人';
    else if (/护卫|统领|兵/.test(role)) text = '当值巡街';
    else if (/寡妇|绣|妇人/.test(role)) text = '在家做针线';
    a.activity = { text, at: world.clock?.hour || 0, day: world.clock?.day || 1 };
  }
}

/**
 * 店铺客流：开门时把街上的公子/世家/富商/客商请进堂里，关门前散回。
 * 纯本地移动，不花 token；不然产业开张了，楼里还是空的。
 */
export function runBusinessTraffic(world) {
  const hour = Number(world.clock?.hour) || 0;
  const day = Number(world.clock?.day) || 1;
  const props = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
  const openAt = (p, h) => {
    const open = Number(p?.openHour) || 9;
    const close = Number(p?.closeHour) || 22;
    let hh = h;
    if (close <= open && hh < open) hh += 24;
    return hh >= open && hh < close;
  };

  let moved = 0;
  const served = new Set();
  for (const p of props) {
    if (!p || !p.placeId || !world.places?.[p.placeId]) continue;
    if (!/开张|营业/.test(String(p.status || '')) || !(Number(p.incomePerDay) > 0)) continue;
    const floor = p.rooms?.f1?.id && world.places?.[p.rooms.f1.id] ? p.rooms.f1.id
      : (world.places?.[`${p.placeId}__f1`] ? `${p.placeId}__f1` : p.placeId);
    if (!world.places?.[floor]) continue;
    served.add(p.placeId);
    for (const [pid, pl] of Object.entries(world.places || {})) {
      if (pl && String(pl.parent || '') === String(p.placeId)) served.add(pid);
    }

    // 打烊的产业：把客人散回，不赶别家还在营业的客人
    if (!openAt(p, hour)) {
      for (const a of Object.values(world.actors || {})) {
        if (!a || a.dead || a.trafficPlace !== p.placeId) continue;
        const back = world.places?.[a.home] ? a.home : 'street';
        try { moveActor(world, a.id, back, 'world', '打烊散客'); } catch { /* 忽略 */ }
        delete a.trafficPlace;
        delete a.trafficFloor;
      }
      continue;
    }

    // 开门：掌柜伙计到前堂当值（不只看 staffIds，老产业的人也要上堂）
    const staffRoster = Object.values(world.actors || {}).filter((a) => a && !a.dead
      && (a.location === p.placeId || String(world.places?.[a.location]?.parent || '') === String(p.placeId))
      && /掌柜|伙计|跑堂|账房|头牌|花魁|琴师|歌女|厨子|护院/.test(String(a.role || ''))
      && (String(a.workplaceId || '') === String(p.placeId)
        || String(a.home || '') === String(p.placeId)
        || String(a.quarters || '') === String(p.placeId)
        || (Array.isArray(p.staffIds) && p.staffIds.includes(a.id))));
    for (const staff of staffRoster) {
      if (staff.location === floor) continue;
      try { moveActor(world, staff.id, floor, 'world', '当值上堂'); } catch { /* 忽略 */ }
    }

    // 客人：白天从街市找；晚上允许本地世家公子从家里出来吃酒听曲
    const late = hour >= 22 || hour < 6;
    const want = Math.max(1, Math.min(3, Math.round((Number(p.incomePerDay) || 1) / 15)));
    const candidates = Object.values(world.actors || {}).filter((a) => a && !a.dead
      && a.id !== 'husband' && a.location !== floor && !a.trafficPlace
      && !a.humanBound && !a.household && !/^usr_/.test(String(a.id))
      && /公子|世家|富商|客商|乡绅|才子|文人|贵客|达官/.test(String(a.role || ''))
      && (
        a.location === 'street'
        || /街|市|market/.test(String(world.places?.[a.location]?.name || ''))
        || (late && /临江/.test(String(world.places?.[a.location]?.name || '')))
      ))
      .slice(0, want);
    for (const a of candidates) {
      try {
        const r = moveActor(world, a.id, floor, 'world', '进店听曲吃酒');
        if (r?.ok) {
          a.trafficPlace = p.placeId;
          a.trafficFloor = floor;
          a.trafficDay = day;
          a.activity = { text: `在${p.name}吃酒听曲`, at: hour, day };
          moved += 1;
        }
      } catch { /* 忽略 */ }
    }
  }

  // 全城其它铺子：不是只有相公名下的产业才有人间烟火
  const shopName = /(铺|店|楼|坊|馆|阁|肆|栈|行|庄|堂|斋|轩)(子)?$/;
  for (const [pid, pl] of Object.entries(world.places || {})) {
    if (!pl || !pl.name || served.has(pid)) continue;
    if (pl.parent) continue; // 只处理临街/独立铺面，楼层由上层的产业处理
    const name = String(pl.name);
    if (!shopName.test(name) || /宅|府|院|祠|房|间|仓库|仓房|街|市|场/.test(name)) continue;
    if (!Number(pl.openHour)) Object.assign(pl, businessHoursFor(name, pl.use || ''));
    const floor = pl.rooms?.f1?.id && world.places?.[pl.rooms.f1.id] ? pl.rooms.f1.id
      : (world.places?.[`${pid}__f1`] ? `${pid}__f1` : pid);
    if (!world.places?.[floor]) continue;
    const workers = Object.values(world.actors || {}).filter((a) => a && !a.dead
      && (a.location === pid || String(world.places?.[a.location]?.parent || '') === pid)
      && /掌柜|老板|东家|伙计|跑堂|账房|厨子|琴娘|舞娘|头牌|老板娘/.test(String(a.role || '')));
    if (!workers.length) continue;

    if (!openAt(pl, hour)) {
      for (const a of Object.values(world.actors || {})) {
        if (!a || a.dead || a.trafficPlace !== pid) continue;
        const back = world.places?.[a.home] ? a.home : 'street';
        try { moveActor(world, a.id, back, 'world', '打烊散客'); } catch { /* 忽略 */ }
        delete a.trafficPlace;
        delete a.trafficFloor;
      }
      continue;
    }

    const late = hour >= 22 || hour < 6;
    const candidates = Object.values(world.actors || {}).filter((a) => a && !a.dead
      && a.id !== 'husband' && a.location !== floor && !a.trafficPlace
      && !a.humanBound && !a.household && !/^usr_/.test(String(a.id))
      && /客人|公子|世家|富商|客商|乡绅|才子|文人|贵客|达官|茶客|酒客|买主|顾客/.test(String(a.role || ''))
      && (a.location === 'street'
        || /街|市|market/.test(String(world.places?.[a.location]?.name || ''))
        || (late && /临江/.test(String(world.places?.[a.location]?.name || '')))))
      .slice(0, 1);
    for (const a of candidates) {
      try {
        const r = moveActor(world, a.id, floor, 'world', '进店买东西');
        if (r?.ok) {
          a.trafficPlace = pid;
          a.trafficFloor = floor;
          a.trafficDay = day;
          a.activity = { text: `在${name}看货`, at: hour, day };
          moved += 1;
        }
      } catch { /* 忽略 */ }
    }
  }
  if (moved) console.log(`[Traffic] ${moved} 位客人进店`);
  return moved;
}

function runSchedules(world) {
  const husbandPlace = world.actors?.husband?.location;
  for (const actor of Object.values(world.actors || {})) {
    if (!Array.isArray(actor.schedule)) continue;
    for (const slot of actor.schedule) {
      if (slot.at === world.clock.hour && slot.place) {
        if (actor.jailed) continue;
        // 刚被主人请走的人，几个时辰内不许自己回来
        if (actor.awayUntil) {
          const d = actor.awayUntil;
          if (Number(d.day) === (Number(world.clock?.day) || 1) && Number(d.hour) > (Number(world.clock?.hour) || 0)) continue;
          delete actor.awayUntil;
        }
        actor.activity = { text: String(slot.do || ''), at: world.clock.hour, day: world.clock.day };
        if (actor.location === slot.place) continue;
        // 正在私会的人不打断；被相公派出去的人（外派豁免期内）也不拉回来；在押服刑者严禁外出走动作息
        if (actor.intimacy?.ritual === 'unlocked') continue;
        if (actor.intimacy?.ritual === 'unlocked') continue;
        if (actor.away && Number(actor.away.untilDay) >= Number(world.clock.day)) continue;
        moveActor(world, actor.id, slot.place, 'world', String(slot.do || ''));
        actor.activity = { text: String(slot.do || ''), at: world.clock.hour, day: world.clock.day };
        // 主子（不含正妻本人）走到相公所在之处 → 主动来见
        if (
          husbandPlace &&
          actor.location === husbandPlace &&
          actor.id !== 'husband' &&
          actor.id !== 'waner' &&
          (actor.id === 'yunnia' || actor.id === 'yangzhenhua')
        ) {
          queueProactive(world, {
            reason: 'arrival',
            facts: { who: actor.name, where: world.places?.[actor.location]?.name || actor.location },
            speaker: actor.name,
            fallback: `相公，${actor.name}来了，正在帘外候着呢。`,
            type: 'proactive',
          });
        }
      }
    }
  }
}

/** 清掉过期货：陈年风闻不该攒着一次全推给你 */
function pruneProactive(world) {
  if (!Array.isArray(world.proactive)) return;
  const nowHour = world.clock.day * 24 + world.clock.hour;
  world.proactive = world.proactive
    .filter((p) => {
      if (!p) return false;
      if (p.reason === 'appointment') return true; // 约定必须送达
      if (p.reason === 'arc') return true;         // 她自己的难关，等她上线再看
      if (p.reason === 'court') return true;       // 朝廷打过来了，必须让她知道
      const h = (Number(p.day) || 1) * 24 + (Number(p.hour) || 0);
      return nowHour - h <= 24;
    })
    .slice(-8);
}

/** 到点的约定：人要上门，还要主动告诉相公 */
function fireAppointments(world, events) {
  if (!Array.isArray(world.appointments) || world.appointments.length === 0) return;
  const nowHour = world.clock.day * 24 + world.clock.hour;
  const keep = [];

  for (const ap of world.appointments) {
    const dueHour = (Number(ap.day) || 0) * 24 + (Number(ap.hour) || 0);
    if (dueHour > nowHour) {
      keep.push(ap);
      continue;
    }

    const actor =
      (ap.actorId && world.actors?.[ap.actorId]) ||
      world.actors?.[ap.name] ||
      Object.values(world.actors || {}).find((a) => a && a.name === ap.name);

    // 到点了：相公是否真在那个地方？（老数据可能存的是地名而非地点 id）
    let meetPlace = ap.place || world.actors?.husband?.location;
    if (meetPlace && !world.places?.[meetPlace]) {
      const hit = Object.keys(world.places || {}).find((id) => String(world.places[id]?.name || '') === String(meetPlace));
      if (hit) meetPlace = hit;
    }
    const husbandThere = !meetPlace || world.actors?.husband?.location === meetPlace;
    // 她按时去了约定的地方（不管相公来没来）
    if (actor && meetPlace) moveActor(world, actor.id, meetPlace, 'world', '赴约');

    if (husbandThere) {
      // 会面成了
      events.push(
        nextEvent(world, {
          action: 'appointment_met',
          actor: actor?.id || 'system',
          payload: { who: ap.name, text: ap.text },
          isPublic: true,
        }),
      );
      queueProactive(world, {
        reason: 'appointment',
        facts: { who: ap.name, text: ap.text, met: true },
        speaker: actor ? actor.name : ap.name,
        fallback: `${actor?.name || ap.name}已在${world.places?.[meetPlace]?.name || '约定处'}候着：${ap.text || '到点提醒'}`,
        force: true,
      });
    } else {
      // 失约：她白等一场，这件事必须有后果
      const rel = actor?.relations?.husband;
      if (rel && typeof rel.grievance === 'number') {
        rel.grievance = Math.max(0, Math.min(100, rel.grievance + 3));
      }
      events.push(
        nextEvent(world, {
          action: 'appointment_missed',
          actor: actor?.id || 'system',
          place: meetPlace || null,
          payload: { who: ap.name, text: ap.text, place: world.places?.[meetPlace]?.name || '' },
          isPublic: true,
        }),
      );
      const safeSpeaker = actor ? actor.name : (world.actors?.[ap.name]?.name || String(ap.name || ''));
      queueProactive(world, {
        reason: 'appointment_missed',
        facts: { who: safeSpeaker, text: ap.text, place: world.places?.[meetPlace]?.name || '' },
        speaker: safeSpeaker,
        fallback: `${safeSpeaker}在${world.places?.[meetPlace]?.name || '约定处'}等了一场，相公没来。`,
        force: true,
      });
    }

    // 周期性约定（如「每旬晌午雅阁见面」）：触发后自动排下一次，不会约一次就断
    if (Number(ap.every) > 0) {
      keep.push({
        ...ap,
        day: Number(ap.day) + Number(ap.every),
        madeAt: { day: world.clock.day, hour: world.clock.hour },
      });
    }
  }

  world.appointments = keep;
}

/** 到期的待发酵事件 */
function fireDue(world, events) {
  if (!Array.isArray(world.pending) || world.pending.length === 0) return;
  const stillPending = [];
  for (const item of world.pending) {
    if (Number(item.due) <= world.clock.day) {
      events.push(
        nextEvent(world, {
          action: 'event_fired',
          place: item.place || 'street',
          payload: { id: item.id, desc: item.desc, severity: item.severity || 1 },
          isPublic: true,
        }),
      );
      applyEffects(world, item.effects);
      // 出事了，得让屋里人知道
      queueProactive(world, {
        reason: 'event',
        facts: { desc: item.desc, severity: item.severity || 1 },
        fallback: `相公，外头出了事——${item.desc}。`,
        type: 'proactive',
      });
    } else {
      stillPending.push(item);
    }
  }
  world.pending = stillPending;
}

/**
 * 1:1 同步模式：世界时间直接取现实时钟，不靠累加（累加会因锚点分钟数产生最多 59 分钟偏差）
 */
function syncToRealClock(world, nowMs) {
  const d = new Date(nowMs);
  const realHour = d.getHours();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const lastIso = world.flags?.realDateMark || iso;
  if (lastIso !== iso) {
    world.clock.day = (Number(world.clock.day) || 1) + 1;
    world.flags = world.flags || {};
    world.flags.realDateMark = iso;
  } else if (!world.flags?.realDateMark) {
    world.flags = world.flags || {};
    world.flags.realDateMark = iso;
  }
  if (world.clock.hour !== realHour) world.clock.hour = realHour;
}

/** 到点收回"在外办差"的状态：away 过期就销账，别让人永远挂着出差 */
function sweepAway(world) {
  const day = Number(world.clock?.day) || 1;
  for (const a of Object.values(world.actors || {})) {
    if (!a || a.dead || !a.away) continue;
    if (Number(a.away.untilDay) >= day) continue;
    delete a.away;
    if (a.activity && /差|去|离|办/.test(String(a.activity.text || ''))) {
      a.activity = null;
    }
  }
}

function advanceHour(world, events, nowMs) {
  world.clock.hour += 1;
  try { sweepAway(world); } catch { /* 忽略 */ }
  // 每小时：宅中人的作息（按他住的院子与这间院子的用处走，房间没展开就先展开）
  try {
    const hourNow = Number(world.clock?.hour) || 0;
    for (const a of Object.values(world.actors || {})) {
      if (!a || a.dead || a.jailed || a.away) continue;
      if (!a.home || !world.places?.[a.home]) continue;
      // 只看"住处是不是一座宅子/一间院子"（数据判定，不靠名字猜——外城的「XX家」也要能走）
      const homePlace = world.places[a.home];
      if (!homePlace?.residence && !homePlace?.parent) continue;
      const to = roomForHour(world, a, hourNow);
      if (!to || to === a.location) continue;
      const r = moveActor(world, a.id, to, 'world', '按作息走动');
      if (r?.ok) {
        const slot = routineFor(world, a).filter((s) => Number(s.at) <= hourNow).pop();
        a.activity = { text: slot?.do || '在自己宅里走动', at: hourNow, day: world.clock?.day || 1 };
      }
    }
  } catch (err) {
    console.warn('[RoomLife] 作息失败：', err.message);
  }

  // 每小时：世界自己往前推一格（米价、民心、债），只动事实不动台词
  try {
    const tick = advanceWorldTick(world, world.clock.hour);
    if (tick && tick.note && tick.note !== '无事') console.log(`[Tick] ${world.clock.day}日${world.clock.hour}时：${tick.note}`);
  } catch (err) {
    console.warn('[Tick] 推进失败：', err.message);
  }

  // 每小时：私宅巡检——不是这宅子的人，待久了或入夜就请出去
  try {
    evictTrespassers(world, events, nextEvent);
  } catch (err) {
    console.warn('[Dwelling] 私宅巡检失败：', err.message);
  }
  if (world.clock.hour >= 24) {
    world.clock.hour = 0;
    // 换日之前先对一次账：昨日开盘 + 昨日流水 应等于今日银子
    try { reconcileMoney(world, Number(world.clock?.day) || 1); } catch { /* 忽略 */ }
    world.clock.day += 1;
    try { world.flags = world.flags || {}; world.flags.dayOpenSilver = Math.round((Number(world.assets?.silver) || 0) * 100) / 100; } catch { /* 忽略 */ }

  // 世界日翻篇时自愈一次：账本坏了它自己修，不靠人管
    try {
      const fixes = healWorld(world);
      if (fixes.length > 0) {
        console.log(`[Heal] 自动修复 ${fixes.length} 处：`);
        fixes.slice(0, 8).forEach((f) => console.log(`  - ${f}`));
      }
    } catch (err) {
      console.warn('[Heal] 自愈失败：', err.message);
    }
    advancePregnancies(world, events);

    // 个人主线：她不上线，她的难关也会往前走
    try {
      ensureArcs(world);
      ensureCourt(world);
      ensureTerrain(world);
      advanceArcs(world, events, (opts) => queueProactive(world, { type: 'arc', ...opts }), nextEvent);
      // 躺平到限期：世界替她做决定（结果由她的处境算出来）
      for (const actorId of Object.keys(world.arcs || {})) {
        const res = resolveArc(world, actorId);
        if (!res) continue;
        addMemory(world, { text: res.memory, about: [actorId] });
        events.push(
          nextEvent(world, {
            action: 'arc_resolved',
            actor: actorId,
            place: world.actors?.[actorId]?.location || null,
            payload: { text: res.text },
            isPublic: false,
          }),
        );
        queueProactive(world, {
          to: actorId,
          reason: 'arc',
          facts: { 结果: res.text },
          fallback: res.text,
          force: true,
          type: 'arc',
        });
      }
    } catch (err) {
      console.warn('[Arc] 主线推进失败：', err.message);
    }
    onNewDay(world, events);
  }

  // 亥时各回各家：客人不会永远赖在别人家里（正陪在相公身边的除外）
  if (world.clock.hour === 21) {
    const here = world.actors?.husband?.location;
    for (const a of Object.values(world.actors || {})) {
      if (!a || a.dead || a.kind === 'human' || a.id === 'husband') continue;
      const home = a.home && world.places?.[a.home] ? a.home : null;
      if (!home) continue;
      if (a.location === home) continue;
      // 哪怕就在相公跟前，天黑了也要回自己家；只有正在私会时例外
      if (a.intimacy?.ritual === 'unlocked') continue; // 正在私会，别打断
      moveActor(world, a.id, home, 'world', '天黑回家');
      events.push(
        nextEvent(world, {
          action: 'npc_home',
          actor: a.id,
          place: home,
          payload: { text: `${a.name}回了${world.places[home]?.name || '家'}` },
          isPublic: false,
        }),
      );
    }
  }

  // 每日辰时开市：阿吉报送市井风闻（世界不必等午夜才有动静）
  if (world.clock.hour === GOSSIP_HOUR) {
      const reportText = buildMorningReport(world);
      events.push(
        nextEvent(world, {
          action: 'morning_report',
          place: 'tea_house',
          payload: { text: reportText },
          isPublic: true,
        }),
      );
      queueProactive(world, {
        reason: 'morning_report',
        facts: { report: reportText },
        fallback: reportText,
        type: 'proactive',
        force: true,
      });
  }

  // 未时（14 点）：手里没事、也没有约在身 → 世界主动递一件江南商海与红颜要你决断的事，坐镇家主乾坤
  if (world.clock.hour === 14) {
    const businessHooks = [
      {
        speaker: '运河大酒楼·账房',
        place: '运河码头三层大酒楼',
        actorId: 'npc_accountant_zhou',
        placeId: 'place_44',
        text: '【运河大酒楼·账房】：东家，扬州盐帮汪总商派人送来五十两定金，要包下明儿整座天字阁办寿宴，大厨特遣小的来请示东家意下如何？',
        fallback: '【运河大酒楼·账房】：东家，扬州盐商汪总商要包办天字阁寿宴，掌柜特请东家定夺！',
      },
      {
        speaker: '运河大酒楼·掌柜',
        place: '运河码头三层大酒楼',
        actorId: 'npc_1794031464988_603',
        placeId: 'place_44',
        text: '【运河大酒楼·掌柜】：东家，知府衙门差官今儿来订席，后日按察司大员抵临江，要在大酒楼设官宴，点名配于家酒肆的桂花酿，掌柜问东家可要亲自过目菜单？',
        fallback: '【运河大酒楼·掌柜】：东家，知府衙门订下后日大酒楼官席，请东家过目！',
      },
      {
        speaker: '二娘子·芸娘',
        place: '临江茶坊老店',
        actorId: 'wife_secondary',
        placeId: 'tea_shop',
        text: '【二娘子·芸娘】：相公，今日茶坊老店新蒸的龙井茶糕一出笼便被抢光了，好些老茶客说明日给他们留两盒，相公晚些得空来尝尝新出炉的热茶糕吗？',
        fallback: '【二娘子·芸娘】：相公，老店茶糕极好卖，相公晚些回房来尝尝鲜么？',
      },
      {
        speaker: '货栈总管·采云',
        place: '翟家货栈',
        actorId: 'yang_caiyun',
        placeId: 'warehouse',
        text: '【货栈总管·采云】：东家，水路上刚靠泊了徽州大茶船，客商要以大宗匀咱们一批紫阳春茶，掌柜请东家拿个定夺！',
        fallback: '【货栈总管·采云】：东家，两淮大茶船靠岸，客商大宗求购，请东家定夺！',
      },
    ];
    const hook = businessHooks[Math.abs(Number(world.clock.day) || 1) % businessHooks.length];
    queueProactive(world, {
      reason: 'business_hook',
      facts: { day: world.clock.day, hookText: hook.text },
      speaker: hook.speaker,
      place: hook.place,
      actorId: hook.actorId,
      placeId: hook.placeId,
      isLetter: true,
      text: hook.text,
      fallback: hook.fallback,
      type: 'proactive',
      force: true,
    });
  }

  // 世情与产业主动呈报调度器：主仆定夺请示 + 妻妾红颜温存私语（告别死寂“半活”）
  // 世界时整点保留重要作息节点，其余常态由 dispatchNaturalProactive 现实自然间隔动态补位
  const chour = Number(world.clock?.hour) || 0;
  const cday = Number(world.clock?.day) || 1;

  // 1. 晨间巳时（9时）：掌柜/下人请示定夺要务
  if (chour === 9) {
    const pOptions = [
      {
        speaker: '掌柜·钱书办',
        actorId: 'npc_49',
        reason: 'staff_report',
        text: '【掌柜·钱书办】：少掌柜，鑫雅阁歌舞名册已立好底稿，县衙户房刘主簿今晚欲来品茗听曲，问能否腾出一间清幽雅座？请少掌柜示下。',
        place: '临江·鑫雅阁',
      },
      {
        speaker: '大掌柜·周有财',
        actorId: 'npc_accountant_zhou',
        reason: 'staff_report',
        text: '【大掌柜·周有财】：东家，运河码头今早泊来两艘淮盐大官船，船老大托人来问，今夜要在酒楼包下五桌上好席面，请东家示下可否接下？',
        place: '运河码头三层大酒楼',
      },
      {
        speaker: '账房·罗叔',
        actorId: 'npc_accountant_luo',
        reason: 'staff_report',
        text: '【账房·罗叔】：少掌柜，老茶坊后院春茶炒制好了三成，头道香气极正，紫阳山茶农催着结算二道茶定金，请少掌柜示下。',
        place: '临江茶坊老店',
      },
    ];
    const pick = pOptions[cday % pOptions.length];
    queueProactive(world, {
      ...pick,
      fallback: pick.text,
      type: 'proactive',
      force: true,
    });
  }

  // 2. 午后申时（15时）：名流往来与新铺筹备
  if (chour === 15) {
    const husHonor = getHusbandProactiveHonor(world);
    const sOptions = [
      {
        speaker: '侧室·婉宁',
        actorId: '临江_gentry_1_小姐',
        reason: 'wife_care',
        text: '【侧室·婉宁】：相公，鑫雅阁名帖与东跨院的屏风采买妾身已着人备妥了。何时得空，妾身在房里候相公一同掌眼。',
        place: '临江·王宅·东跨院',
      },
      {
        speaker: '门房·老周',
        actorId: 'staff_gatekeeper',
        reason: 'visitor_notice',
        text: `【门房·老周】：${husHonor.lordCall}，外头有两淮客商与地方乡绅递了拜帖名帖，说仰慕${husHonor.merchantCall}威名，求见商议两淮水运与茶叶专供之事，拜帖已呈在门房。`,
        place: husHonor.gatePlace,
      },
    ];
    const pick = sOptions[cday % sOptions.length];
    queueProactive(world, {
      ...pick,
      fallback: pick.text,
      type: 'proactive',
      force: true,
    });
  }

  // 3. 入夜戌时（20时）：后宅温存、体己私语与红颜心动求欢
  if (chour === 20) {
    const nOptions = [
      {
        speaker: '正妻·婉儿',
        actorId: 'waner',
        reason: 'night_care',
        text: buildWanerCareText(world, { isNight: true }),
        place: '临江·提督王府·正房',
      },
      {
        speaker: '二房·芸娘',
        actorId: 'yunnia',
        reason: 'night_care',
        text: '【二房·芸娘】：相公，老茶坊今日账目妾身已盘清了，新给你做了一双软底暖靴。炉子上煨着莲子羹，相公何时回房歇息？',
        place: '临江·王宅·西厢房',
      },
      {
        speaker: '老板娘·柳如烟',
        actorId: 'yangcaiyun',
        reason: 'secret_rendezvous',
        text: '【老板娘·柳如烟】：（密信）冤家，今儿货栈后门那批两淮的货总算点清了，掌柜的早早回了乡下。后巷那条清幽小道……你今晚可要来寻我？',
        place: '翟家货栈·后门',
      },
    ];
    const pick = nOptions[cday % nOptions.length];
    if (pick.reason === 'secret_rendezvous' && pick.actorId === 'yangcaiyun') {
      world.signals = Array.isArray(world.signals) ? world.signals : [];
      const existingSig = world.signals.find((s) => s && s.actorId === 'yangcaiyun' && s.placeId === 'goods_shop__backdoor');
      if (existingSig) {
        existingSig.active = true;
        existingSig.day = cday;
      } else {
        world.flags = world.flags || {};
        world.flags.signalSeq = (Number(world.flags.signalSeq) || 0) + 1;
        world.signals.push({
          id: `sig_${world.flags.signalSeq}`,
          actorId: 'yangcaiyun',
          actorName: '柳如烟',
          signal: '三短一长',
          placeId: 'goods_shop__backdoor',
          placeName: '翟家货栈·后门',
          day: cday,
          active: true,
        });
      }
    }
    queueProactive(world, {
      ...pick,
      fallback: pick.text,
      type: 'proactive',
      force: true,
    });
  }

  try {
    runHearings(world, events);
    runPettyCrimes(world, events);
  } catch (err) {
    console.warn('[Case] 民间案子失败：', err.message);
  }

  ensureActivity(world);
  runSchedules(world);
  try { runBusinessTraffic(world); } catch (err) { console.warn('[Traffic] 客流失败：', err.message); }

  runNPCInitiatives(world, events, (opts) => queueProactive(world, { type: 'proactive', ...opts }));
  fireAppointments(world, events);
  fireDue(world, events);
  pruneProactive(world);
}

/**
 * 推进世界。
 * @returns {{world: object, events: object[], steps: number}}
 */
export function tick(dataDir, { now = Date.now(), msPerWorldHour = DEFAULT_MS_PER_WORLD_HOUR } = {}) {
  const world = loadState(dataDir);
  if (!Number.isFinite(world.lastRealAt) || world.lastRealAt <= 0) {
    world.lastRealAt = now;
  }

  // 每次心跳都检查：不依赖"跨点"，重启也不会错过
  try {
    markNpcArcs(world);
    markCourtDecree(world);
  } catch (err) {
    console.warn('[World] 标记失败：', err.message);
  }

  const elapsed = Math.max(0, now - world.lastRealAt);
  const rawSteps = Math.floor(elapsed / msPerWorldHour);
  const steps = Math.min(Math.max(0, rawSteps), MAX_STEPS_PER_TICK);

  const events = [];
  for (let i = 0; i < steps; i += 1) advanceHour(world, events, now);

  // 现实自然间隔主动分发检查（确保即使当前世界时辰未变，现实流逝达到 15 分钟也会自然找人）
  let proactiveAdded = false;
  try {
    proactiveAdded = dispatchNaturalProactive(world, now);
  } catch (err) {
    console.warn('[Proactive] 自然分发异常：', err.message);
  }

  if (steps > 0 || world.court?.pendingDecree || Object.keys(world.npcArcs || {}).length || proactiveAdded) {
    if (steps > 0) world.lastRealAt += steps * msPerWorldHour; // 只吃掉已结算的时间，剩余欠账留到下次
    world.clock.season = seasonOf(world.clock.day);
    world.clock.weather = weatherOf(world.clock.day, world.clock.season);
    world.version = world.version || 1;
    saveState(dataDir, world);
    if (events.length > 0) appendEvents(dataDir, events);
  }

  return { world, events, steps };
}

/**
 * 现实自然间隔的主动事件分发器（自然生活流与掌柜请示）
 * 不再死锁于世界时钟的 9/15/20 整点，而是基于现实流逝时间（15~20分钟）与游标轮巡分发。
 * @param {object} world 
 * @param {number} now 
 * @returns {boolean} 是否分发了新消息
 */
export function dispatchNaturalProactive(world, now = Date.now()) {
  if (!world) return false;
  world.flags = world.flags || {};
  world.proactive = Array.isArray(world.proactive) ? world.proactive : [];

  // 若当前队列中已有属于相公且尚未过期的主动消息，暂不堆积
  const pendingHusband = world.proactive.filter(
    (item) => item && (item.to || 'husband') === 'husband' && item.text && (Number(item.at) || 0) <= now + 300000
  );
  if (pendingHusband.length >= 2) return false;

  const lastRealMs = Number(world.flags.lastNaturalProactiveRealMs) || 0;
  // 自然流逝间隔：15 分钟（900,000 毫秒）
  const MIN_INTERVAL_MS = 15 * 60 * 1000;
  if (lastRealMs > 0 && (now - lastRealMs) < MIN_INTERVAL_MS) {
    return false;
  }

  const husHonor = getHusbandProactiveHonor(world);
  const isMarriedYang = (world.marriages || []).some((m) => m.name?.includes('采儿') || m.who === 'yangzhenhua');
  const yangText = isMarriedYang
    ? '【正室·采儿】：相公，知府衙门议及两淮河防与运河茶引，我爹特意夸赞了相公整肃沿江卫所之大功。相公今晚可回房用膳？妾身亲手备了江南糕点候着相公。'
    : `【知府千金·杨采儿】：（官笺）${husHonor.letterCall}，知府衙门议及两淮河防与运河茶引，家父特意提了你的兵符文书与王家茶船条陈。若得空，过府中堂一叙。`;

  const pool = [
    // 1. 运河码头大酒楼 · 大掌柜周有财
    {
      speaker: '大掌柜·周有财',
      actorId: 'npc_accountant_zhou',
      reason: 'staff_report',
      text: '【大掌柜·周有财】：东家，运河码头泊来两艘淮盐官船，船头大管事托人来问，今夜要在咱们大酒楼顶层包下三桌上等席面，请东家示下可否接下？',
      place: '运河码头三层大酒楼',
      isLetter: true,
    },
    // 2. 正妻·沈婉儿 · 后宅温存关心（严格按真实孕周分阶段，绝不早孕胡写胎动）
    {
      speaker: '正妻·婉儿',
      actorId: 'waner',
      reason: 'wife_care',
      text: buildWanerCareText(world, { isNight: false }),
      place: '临江·提督王府·正房',
      isLetter: true,
    },
    // 3. 鑫雅阁 · 掌柜钱书办
    {
      speaker: '掌柜·钱书办',
      actorId: 'npc_49',
      reason: 'staff_report',
      text: '【掌柜·钱书办】：少掌柜，鑫雅阁歌舞名册已立好底稿，县衙户房刘主簿今晚欲来品茗听曲，问能否腾出一间清幽雅座？请少掌柜示下。',
      place: '临江·鑫雅阁',
      isLetter: true,
    },
    // 4. 二房·林芸娘 · 体贴小意
    {
      speaker: '二房·芸娘',
      actorId: 'yunnia',
      reason: 'wife_care',
      text: '【二房·芸娘】：相公，老茶坊今日的散客茶钱与紫阳山茶账妾身已理得妥当。炉上慢火温着百合莲子羹，相公何时得空尝上一碗？',
      place: '临江·王宅·西厢房',
      isLetter: true,
    },
    // 5. 运河货船 · 家丁伍兰
    {
      speaker: '家丁·伍兰',
      actorId: 'staff_wulan',
      reason: 'staff_report',
      text: '【家丁·伍兰】：东家，运河上的货船刚从镇江运回一批景德镇细瓷与两淮茶叶行市底细，小的正带着伙计在码头候着，等东家示下如何交割。',
      place: '运河码头',
      isLetter: true,
    },
    // 6. 侧室·崔婉宁 · 名门千金东跨院候叙
    {
      speaker: '侧室·婉宁',
      actorId: '临江_gentry_1_小姐',
      reason: 'wife_care',
      text: '【侧室·婉宁】：相公，东跨院采买的紫檀案头与新铺屏风样式已有着落。妾身备了上好的碧螺春，候相公得空过来一同掌眼定夺。',
      place: '临江·王宅·东跨院',
      isLetter: true,
    },
    // 7. 临江茶坊老店 · 账房罗叔
    {
      speaker: '账房·罗叔',
      actorId: 'npc_accountant_luo',
      reason: 'staff_report',
      text: '【账房·罗叔】：少掌柜，老茶坊后院春茶炒制好了三成，头道茶香极正，紫阳山茶农催着结算二道茶定金，请少掌柜示下。',
      place: '临江茶坊老店',
      isLetter: true,
    },
    // 8. 翟家货栈老板娘·柳如烟 · 私下密信
    {
      speaker: '老板娘·柳如烟',
      actorId: 'yangcaiyun',
      reason: 'secret_rendezvous',
      text: '【老板娘·柳如烟】：（密信）冤家，两淮水路这几日漕兵查得紧，但后巷暗栈那批好货我替你扣下了。今夜若有空，你来货栈后院寻我一趟？',
      place: '翟家货栈·后门',
      isLetter: true,
    },
    // 9. 王宅门房 · 老周
    {
      speaker: '门房·老周',
      actorId: 'staff_gatekeeper',
      reason: 'visitor_notice',
      text: `【门房·老周】：${husHonor.lordCall}，外头有两淮客商与地方乡绅递了拜帖名帖，说仰慕${husHonor.merchantCall}威名，求见商议两淮水运与茶叶专供之事，拜帖已呈在门房。`,
      place: husHonor.gatePlace,
      isLetter: true,
    },
    // 10. 知府千金 · 杨采儿（过府一叙，地点归正为杨府）
    {
      speaker: isMarriedYang ? '正室·采儿' : '知府千金·杨采儿',
      actorId: 'yangzhenhua',
      reason: 'official_note',
      text: yangText,
      place: isMarriedYang ? '临江·提督王府·正房暖阁' : '杨府',
      isLetter: true,
    },
  ];

  // 7. 慕名倾心：四界红颜（皇室妃嫔公主 + 官宦贵妇 + 世家千金 + 百姓美妇）主动投递香笺求见幽会
  const husLoc = world.actors?.husband?.location || 'husband_room';
  const husPlaceName = world.places?.[husLoc]?.name || husLoc;
  const inPalace = husLoc.startsWith('palace_');

  // 🛡️ 天牢提审绝对隔离；在紫禁城皇宫内时屏蔽市井商贾信，但【放行大内妃嫔与公主托小太监/宫女暗传的皇室密信】！
  if (husLoc === 'capital_prison') {
    return false;
  }

  let effectivePool = inPalace ? [] : pool;
  try {
    const admirerMail = pickProactiveAdmirerLetter(world, { preferRoyal: inPalace });
    if (admirerMail) {
      effectivePool = [admirerMail, ...effectivePool];
    }
  } catch { /* 忽略 */ }

  if (effectivePool.length === 0) return false;

  const hereActors = Object.values(world.actors || {}).filter(
    (a) => a && !a.dead && a.id !== 'husband' && isSameLocation(a.location, husLoc)
  );
  const hereIds = new Set(hereActors.map((a) => a.id));
  const hereNames = new Set(hereActors.flatMap((a) => [a.name, a.name.length > 2 ? a.name.slice(-2) : a.name]));

  // 检查已结案或正在等待的信件，避免重复发送相同文本
  world.correspondence = Array.isArray(world.correspondence) ? world.correspondence : [];
  const pendingKeys = new Set(
    world.correspondence
      .filter((c) => c && c.status === 'pending')
      .map((c) => `${c.fromId}_${String(c.messages?.[0]?.text || '').slice(0, 20)}`)
  );

  // 48 小时同文本去重冷却，防止机械复读同一模板信
  const recentLetters = Array.isArray(world.flags.recentLetterKeys) ? world.flags.recentLetterKeys : [];
  const recentActiveKeys = new Set(
    recentLetters
      .filter((x) => x && (now - (Number(x.at) || 0)) < 48 * 3600 * 1000)
      .map((x) => x.key)
  );

  // 严格过滤：在场之人不递信、同府同室不递信、未结案重复事项不递信、48小时内不复读同信
  const validCandidates = effectivePool.filter((p) => {
    // 1. 发信人就在眼前现场：绝对严禁递信！
    if (p.actorId && hereIds.has(p.actorId)) return false;
    for (const hn of hereNames) {
      if (hn && (p.speaker || '').includes(hn)) return false;
    }
    // 2. 空间排他：相公在杨府，杨采儿就在府内，绝不递信
    if (/杨府/.test(husPlaceName) && (/采儿|杨慎之/.test(p.speaker || '') || p.actorId === 'yangzhenhua')) return false;
    // 3. 相公在王宅正房，正房大娘子婉儿绝不递信
    if (/正房/.test(husPlaceName) && (/婉儿/.test(p.speaker || '') || p.actorId === 'waner')) return false;
    // 4. 内容排重：同一件事情如果还在等待回复或48小时内已发过，绝不重复推送
    const cKey = `${p.actorId}_${p.text.slice(0, 20)}`;
    if (pendingKeys.has(cKey) || recentActiveKeys.has(cKey)) return false;
    return true;
  });

  if (validCandidates.length === 0) {
    return false;
  }

  const round = Number(world.flags.proactiveRound) || 0;
  const pick = { ...validCandidates[round % validCandidates.length] };

  // 🛡️ 权威归宿锚定：已入府杨采儿在提督王府正房暖阁，未嫁前在杨府
  if (pick.actorId === 'yangzhenhua' || pick.speaker?.includes('杨采儿')) {
    pick.place = world.actors?.yangzhenhua?.household ? '临江·提督王府·正房暖阁' : '杨府';
  }

  const queued = queueProactive(world, {
    ...pick,
    fallback: pick.text,
    type: 'proactive',
    force: true,
  });

  if (queued) {
    world.flags.lastNaturalProactiveRealMs = now;
    world.flags.proactiveRound = round + 1;
    const sentKey = `${pick.actorId}_${pick.text.slice(0, 20)}`;
    world.flags.recentLetterKeys = [
      ...recentLetters.filter((x) => x && (now - (Number(x.at) || 0)) < 48 * 3600 * 1000),
      { key: sentKey, at: now },
    ].slice(-12);
    // 红颜密信同步写入鸿雁传书信箱，方便相公随时点开直达约见地点幽会
    if (pick.isLetter && pick.actorId) {
      try {
        openCorrespondence(world, {
          fromId: pick.actorId,
          fromName: pick.actorName || pick.speaker,
          to: 'husband',
          kind: 'letter',
          privacy: 'private',
          placeId: pick.placeId || '',
          placeName: pick.place || '',
          source: pick.isRoyal ? '大内秘传' : '红颜香笺',
          text: pick.text,
          key: `admirer_${pick.actorId}_d${world.clock?.day || 1}`,
        });
      } catch { /* 忽略 */ }
    }
    return true;
  }
  return false;
}

/**
 * 手动快进世界天数（一旬 10 日 / 一月 30 日）：
 * 逐日推进时钟、孕期与足月分娩、自有产业日结，且不乱搬人、不破坏连续性。
 */
export function fastForwardDays(world, daysInput = 10, { events = [] } = {}) {
  const days = Math.max(1, Math.min(60, Math.floor(Number(daysInput) || 10)));
  world.clock = world.clock || { day: 1, hour: 8 };
  const startDay = Number(world.clock.day) || 1;
  const startTreasury = Number(world.court?.treasury?.silver) || 0;
  let totalIncome = 0;
  const births = [];
  const fiscalAlerts = [];
  const beforeActors = new Set(Object.keys(world.actors || {}));

  for (let i = 0; i < days; i++) {
    world.clock.day = (Number(world.clock.day) || 1) + 1;
    if (world.calendar && Number.isFinite(Number(world.calendar.day))) {
      world.calendar.day = Number(world.calendar.day) + 1;
      while (world.calendar.day > 30) {
        world.calendar.day -= 30;
        world.calendar.month = (Number(world.calendar.month) || 1) + 1;
        if (world.calendar.month > 12) {
          world.calendar.month = 1;
          world.calendar.year = (Number(world.calendar.year) || 1) + 1;
        }
      }
    }
    const dayEvs = [];
    runLifecycle(world, dayEvs, () => {});
    runTreasury(world, dayEvs);
    for (const ev of dayEvs) {
      events.push(ev);
      if (ev?.action === 'birth') births.push(ev.payload?.text || '后宅添丁');
      if (ev?.action === 'disaster' || ev?.action === 'pirate_raid' || ev?.action === 'relief_short') {
        fiscalAlerts.push(`第${world.clock.day}日：${ev.payload?.text || ev.action}`);
      }
    }
    // 按日结算相公自有正常营运产业日收益
    const props = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
    let dayInc = 0;
    for (const pr of props) {
      if (!pr || pr.closed || pr.destroyed) continue;
      if (pr.owner && pr.owner !== 'husband' && pr.keeper !== 'husband') continue;
      const inc = Number(pr.incomePerDay) || 0;
      if (inc > 0) dayInc += inc;
    }
    totalIncome += dayInc;
  }

  totalIncome = Math.round(totalIncome * 100) / 100;
  if (totalIncome > 0) {
    world.assets = world.assets || {};
    world.assets.silver = Math.round(((Number(world.assets.silver) || 0) + totalIncome) * 100) / 100;
    world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
    world.ledger.push({
      day: world.clock.day,
      hour: Number(world.clock.hour) || 8,
      delta: totalIncome,
      balance: world.assets.silver,
      subject: `时光快进${days}日·名下产业合计净进项`,
      category: 'income',
    });
  }

  for (const [id, a] of Object.entries(world.actors || {})) {
    if (!beforeActors.has(id) && a?.name) {
      if (!births.some((b) => b.includes(a.name))) births.push(`${a.role || '喜添新丁'}「${a.name}」诞生`);
    }
  }

  const pregSummary = Object.values(world.actors || {})
    .filter((a) => a?.pregnancy && !a.pregnancy.born)
    .map((a) => `${a.name}：${formatPregnancy(a.pregnancy.days)}`);

  const endTreasury = Number(world.court?.treasury?.silver) || 0;
  const treasuryDelta = Math.round((endTreasury - startTreasury) * 100) / 100;
  const fiscalProj = computeFiscalProjection(world);

  return {
    ok: true,
    daysSkipped: days,
    fromDay: startDay,
    toDay: world.clock.day,
    totalIncome,
    silver: world.assets?.silver || 0,
    treasurySilver: endTreasury,
    treasuryDelta,
    fiscalGrade: fiscalProj.grade,
    avgUnrest: fiscalProj.avgUnrest,
    avgWealth: fiscalProj.avgWealth,
    fiscalAlerts: fiscalAlerts.slice(0, 6),
    births,
    pregnancies: pregSummary,
  };
}

/** 只读取当前世界（不推进）*/
export function peek(dataDir) {
  return loadState(dataDir);
}

/**
 * 启动世界时钟：先补算一次离线时间，之后按间隔心跳。
 * @returns {() => void} 停止函数
 */
export function startWorldClock(dataDir, opts = {}) {
  const {
    intervalMs = DEFAULT_TICK_INTERVAL_MS,
    msPerWorldHour = DEFAULT_MS_PER_WORLD_HOUR,
    enabled = true,
    onAfterTick = null,
  } = opts;
  if (!enabled) {
    console.log('[World] 世界时钟已禁用（config.world.enabled = false）');
    return () => {};
  }

  const run = async () => {
    try {
      const { world, events, steps } = tick(dataDir, { msPerWorldHour });
      if (steps > 0) {
        console.log(
          `[World] 补算 ${steps} 世界小时 → 第${world.clock.day}日 ${shichenOf(world.clock.hour)}，产生 ${events.length} 条事件`,
        );
      }
      // 排队了「该她开口」的请求 → 交给天道现写台词
      if (typeof onAfterTick === 'function') await onAfterTick(world);
    } catch (err) {
      console.warn('[World] tick 失败：', err.message);
    }
  };

  run();
  const timer = setInterval(run, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  console.log(
    `[World] 世界时钟已启动：${Math.round(msPerWorldHour / 1000)} 秒 = 1 世界小时，心跳 ${Math.round(intervalMs / 60000)} 分钟`,
  );
  return () => clearInterval(timer);
}


/** 重算所有产业的当日进项（开业、换日、验收时用） */
export function refreshPropertyIncomes(world) {
  for (const p of (world?.assets?.properties || [])) {
    try {
      calculateDailyIncome(world, p);
    } catch (e) { console.log('[ShopDbg]', p.name, e.message); }
  }
  return (world?.assets?.properties || []).length;
}
