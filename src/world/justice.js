/**
 * 京华风云 · 朝堂刑律、天牢诏狱与清党六步闭环系统（Imperial Justice & Purge System）
 *
 * 核心宗旨：
 *   1. 连续性高于爽感，说过的每句话、做过的每件事都在世界里留下痕迹；
 *   2. 相公身为太子太保兼江南水陆提督，手握尚方宝剑与天下兵权，位在六部之上；
 *   3. 完整打通六步清党司法程序：
 *        ① 秘拿锁入天牢（支持有证/无证直接安罪名抓捕全天下任何目标）
 *        ② 诏狱提审取证（审问逼供产出的暗账血书 100% 实时落入相公随身行囊，层层咬出幕后主谋）
 *        ③ 锦衣卫抄家没产（防重锁，七成充入朝廷国库、三成划作太保军饷入公账流水，搜缴暗账入行囊）
 *        ④ 审判量刑（支持斩立决 / 流放三千里 / 终身监禁 / 革职削籍；无证据也可直接安罪名强判！）
 *        ⑤ 明发上谕·张榜公示天下（降天下民怨、涨相公与天子民心声望、重创崔党、刷屏天下风闻）
 *        ⑥ 圣旨官缺补授（落实天子早朝头一道旨：升老丈人杨慎之为户部右侍郎，及御前呈递铁证平反）
 */

import { moveActor } from './position.js';
import { addMemory } from './memory.js';
import { addItem, itemsOf } from './items.js';
import { syncAutoChronicle } from './auto-chronicle.js';
import { round2 } from './state.js';

/** 朝堂常用罪名模板（支持任意自定义手写罪名） */
export const CHARGE_PRESETS = [
  '贪墨军饷·侵吞国库',
  '结党营私·把持朝政',
  '谋逆通敌·私调兵马',
  '勾结盐枭·私贩官盐',
  '诬陷忠良·篡改底账',
  '欺君罔上·抗旨不遵',
  '玩忽职守·鱼肉百姓',
  '莫须有·太保钦定罪名',
];

/** 刑律量刑类型定义 */
export const PENALTY_SPECS = {
  execute: { key: 'execute', label: '斩立决', desc: '诏狱刑场即刻枭首正法，悬首示众，震慑朝野' },
  exile: { key: 'exile', label: '流放三千里', desc: '剥夺官籍永不叙用，发配宁古塔/岭南充军' },
  imprison: { key: 'imprison', label: '终身监禁', desc: '永远锁拿京师天牢诏狱，终身不得出狱' },
  dismiss: { key: 'dismiss', label: '革职削籍', desc: '褫夺一切功名官阶，贬为庶民永不录用' },
};

/** 崔党核心清查名单 ID（含皇帝乾清宫亲口点名的第一批三人 + 朝堂巨头） */
export const CORE_PURGE_IDS = [
  'qian_shouren',   // 皇帝口述1：户部管粮钱郎中
  'zhou_chengzong', // 皇帝口述2：两淮盐运司运副（崔家门生）
  'ma_zhenbang',    // 皇帝口述3：京营参将（替崔家看兵）
  'suike',          // 户部左侍郎（沈家旧案直接操盘手）
  'luchengye',      // 户部尚书
  'peijingzhi',     // 吏部尚书
  'cuiyuanli',      // 当朝首辅大学士（崔党总魁首）
];

/** 抄家私产估值基准（两，一品首辅/六部尚书按国家巨贪尺度，抄倒崔党可真实充盈国库） */
const ESTATE_VALUE_MAP = {
  cuiyuanli: 350000,
  luchengye: 180000,
  peijingzhi: 150000,
  songyannian: 110000,
  suike: 100000,
  zhou_chengzong: 85000,
  qian_shouren: 75000,
  ma_zhenbang: 60000,
};

function ensureCapitalPrisonPlace(world) {
  world.places = world.places || {};
  if (!world.places.capital_prison) {
    world.places.capital_prison = {
      id: 'capital_prison',
      name: '京师·天牢诏狱（锦衣卫狱）',
      city: '京城',
      kind: '天牢',
      use: 'jail',
      access: 'restricted',
      exits: ['capital_street', 'palace_meridian_gate'],
    };
  }
  return world.places.capital_prison;
}

/**
 * 确保朝堂涉案关键贪官与皇帝口述第一批三名崔党骨干全部实体化
 */
export function ensureCorruptOfficials(world) {
  world.actors = world.actors || {};
  world.court = world.court || {};
  world.court.offices = world.court.offices || {};

  // ── 皇帝在乾清宫亲口点名的第一批三名崔党骨干 ──
  if (!world.actors.qian_shouren) {
    world.actors.qian_shouren = {
      id: 'qian_shouren',
      name: '钱守仁',
      role: '户部管粮郎中',
      gender: 'male',
      age: 44,
      city: '京城',
      location: 'capital_street',
      home: 'capital_street',
      faction: 'chancellor',
      emperorListOrder: 1,
      desc: '天子密谕点名首犯：户部管粮郎中，崔元礼门生，专司京师通仓与两淮漕粮度支，历年以陈充新侵吞军粮十八万两。',
      relations: { husband: { trust: 5, fear: 75, desire: 0, favor: 0, loyalty: 0 } },
    };
  }

  if (!world.actors.zhou_chengzong) {
    world.actors.zhou_chengzong = {
      id: 'zhou_chengzong',
      name: '周承宗',
      role: '两淮盐运司运副',
      gender: 'male',
      age: 49,
      city: '扬州府',
      location: 'dock',
      home: 'dock',
      faction: 'chancellor',
      emperorListOrder: 2,
      desc: '天子密谕点名要犯：两淮盐运司运副，崔府嫡传门生，把持两淮盐引暗箱私贩官盐，岁输相府孝敬银二十五万两。',
      relations: { husband: { trust: 5, fear: 70, desire: 0, favor: 0, loyalty: 0 } },
    };
  }

  if (!world.actors.ma_zhenbang) {
    world.actors.ma_zhenbang = {
      id: 'ma_zhenbang',
      name: '马振邦',
      role: '京营参将',
      gender: 'male',
      age: 41,
      city: '京城',
      location: 'capital_garrison',
      home: 'capital_garrison',
      faction: 'chancellor',
      emperorListOrder: 3,
      desc: '天子密谕点名要犯：京营参将，暗受崔府重金豢养，替崔元礼把持京营三千甲士与西直门兵库，乃相党暗桩。',
      relations: { husband: { trust: 5, fear: 65, desire: 0, favor: 0, loyalty: 0 } },
    };
  }

  // ── 原朝堂涉案重臣 ──
  if (!world.actors.suike) {
    world.actors.suike = {
      id: 'suike',
      name: '随科',
      role: '户部左侍郎',
      gender: 'male',
      age: 46,
      city: '京城',
      location: 'gov_京城',
      home: 'gov_京城',
      faction: 'chancellor',
      desc: '户部左侍郎，崔相心腹死党，当年沈侍郎案直接操盘手，私改总账侵吞漕银二百万两。',
      relations: { husband: { trust: 5, fear: 85, desire: 0, favor: 0, loyalty: 0 } },
    };
  }

  if (!world.actors.luchengye) {
    world.actors.luchengye = {
      id: 'luchengye',
      name: '卢承业',
      role: '户部尚书',
      gender: 'male',
      age: 52,
      city: '京城',
      location: 'capital_street',
      home: 'capital_street',
      faction: 'chancellor',
      desc: '户部尚书，深谙度支做账之道，在崔相庇护下盘剥江南江北军饷与国库税银。',
      relations: { husband: { trust: 15, fear: 65, desire: 0, favor: 0, loyalty: 0 } },
    };
  }

  if (!world.actors.peijingzhi) {
    world.actors.peijingzhi = {
      id: 'peijingzhi',
      name: '裴敬之',
      role: '吏部尚书',
      gender: 'male',
      age: 54,
      city: '京城',
      location: 'palace_wenhua',
      home: 'palace_wenhua',
      faction: 'chancellor',
      desc: '吏部尚书，相党中坚，把持文选司卖官鬻爵，满朝崔党门生多出其手。',
      relations: { husband: { trust: 10, fear: 70, desire: 0, favor: 0, loyalty: 0 } },
    };
  }

  // 保留 songyannian 仅作旧存档兼容，不再与裴敬之抢在任吏部尚书位
  if (world.actors.songyannian && world.actors.peijingzhi && world.court.offices.personnel?.holder === 'peijingzhi') {
    if (!world.actors.songyannian.location) {
      world.actors.songyannian.location = 'palace_wenhua';
      world.actors.songyannian.home = 'palace_wenhua';
    }
    if (world.actors.songyannian.role === '吏部尚书') {
      world.actors.songyannian.role = '吏部左侍郎';
    }
  }

  // 清洗旧版 clock.js 日暴毙率公式误杀的数据污染：
  // 凡朝堂清党核心大员无司法判决（!verdict）且无明确死因（!deadReason）却被随机置为 dead=true 的，恢复生机留待相公与天子亲手清算；
  // 凡相公亲手判斩（有 verdict 或 deadReason）者永久维持已正法。
  const officeRestoreMap = {
    cuiyuanli: 'chancellor',
    luchengye: 'revenue',
    peijingzhi: 'personnel',
  };
  for (const cid of CORE_PURGE_IDS) {
    const a = world.actors?.[cid];
    if (a && a.dead && !a.verdict && !a.deadReason) {
      a.dead = false;
      delete a.deadDay;
      delete a.pendingDeath;
      const offKey = officeRestoreMap[cid];
      if (offKey && world.court?.offices?.[offKey] && !world.court.offices[offKey].holder) {
        world.court.offices[offKey].holder = cid;
        world.court.offices[offKey].vacant = false;
      }
    }
  }

  return world.actors;
}

/**
 * 匹配被相公点名拿办的目标（支持精确 ID、人名、官职代称、皇帝口述代称及全天下任意人物）
 */
export function findTargetOfficial(world, query, { actorId = '', includeDead = false } = {}) {
  ensureCorruptOfficials(world);
  if (actorId && world.actors?.[actorId]) {
    const a = world.actors[actorId];
    if (includeDead || !a.dead) return a;
  }

  const q = String(query || '').trim();
  if (!q) return null;

  // 1. 优先匹配核心朝堂官职与皇帝密谕代称
  if (/钱守仁|钱郎中|管粮郎中|户部.*钱|姓钱/.test(q)) return world.actors.qian_shouren;
  if (/周承宗|盐运司|运副|盐运/.test(q)) return world.actors.zhou_chengzong;
  if (/马振邦|京营参将|京营.*参将|参将/.test(q)) return world.actors.ma_zhenbang;
  if (/随科|随侍郎|户部左侍郎/.test(q)) return world.actors.suike;
  if (/卢承业|卢尚书|户部尚书/.test(q)) return world.actors.luchengye;
  if (/裴敬之|裴尚书|吏部尚书/.test(q)) return world.actors.peijingzhi;
  if (/宋延年|宋侍郎|宋尚书|吏部天官/.test(q)) return world.actors.songyannian || world.actors.peijingzhi;
  if (/崔元礼|崔相|崔阁老|首辅|宰相/.test(q)) return world.actors.cuiyuanli;

  // 2. 精确人名匹配（全天下所有人物皆可锁拿，不仅限于朝堂预设）
  const actors = Object.values(world.actors || {}).filter((a) => a && a.name && a.id !== 'husband' && a.id !== 'emperor' && (includeDead || !a.dead));
  // 优先完全匹配，再按包含匹配（优先匹配较长名字避免误伤）
  actors.sort((a, b) => String(b.name).length - String(a.name).length);
  for (const a of actors) {
    if (q.includes(a.name)) return a;
  }
  for (const a of actors) {
    if (a.name.length >= 2 && q.includes(a.name.slice(-2))) return a;
  }

  // 3. 部院泛指
  if (/户部/.test(q)) return world.actors.qian_shouren || world.actors.suike || world.actors.luchengye;
  if (/吏部/.test(q)) return world.actors.peijingzhi || world.actors.songyannian;

  return null;
}

/**
 * ① 太子太保专权：抓人下诏狱单一入口（无论有无证据，均可直接安罪名锁拿！）
 */
export function arrestActorToPrison(world, query, { reason = '', charge = '', actorId = '', by = 'husband' } = {}) {
  const target = findTargetOfficial(world, query, { actorId });
  if (!target) {
    return { ok: false, error: '未查明该人底细，未能拿办（可在搜索框输入姓名或官职）' };
  }
  if (target.id === 'husband' || target.id === 'emperor') {
    return { ok: false, error: '国之重器，不可妄动' };
  }
  if (target.dead) {
    return { ok: false, error: `${target.name}业已伏法身死` };
  }

  ensureCapitalPrisonPlace(world);

  const origRole = target.formerRole || target.role || '官员';
  const targetName = target.name;
  const finalCharge = String(charge || reason || '结党营私·太保钦定拿办').trim();

  // 1. 褫夺乌纱官袍（保留原官职以便卷宗与公示）
  if (!target.formerRole) target.formerRole = origRole;
  target.role = `待罪阶下囚·原${origRole}`;
  target.prisoner = true;

  // 2. 标记收监天牢并登记所安罪名
  target.jailed = {
    place: 'capital_prison',
    day: world.clock?.day || 1,
    hour: world.clock?.hour || 0,
    reason: finalCharge,
    charge: finalCharge,
    by,
    interrogated: Boolean(target.jailed?.interrogated || target.confessed),
    withoutEvidence: !target.confessed,
  };

  // 3. 物理移动到京师天牢诏狱
  moveActor(world, target.id, 'capital_prison', 'world', '捕送收监京师天牢诏狱');

  // 4. 朝堂官缺空置
  for (const [, off] of Object.entries(world.court?.offices || {})) {
    if (off && off.holder === target.id) {
      off.vacant = true;
      off.formerHolder = target.id;
      off.holder = null;
    }
  }

  // 5. 百官敬畏提升
  if (target.relations?.husband) {
    target.relations.husband.fear = 100;
  }

  // 6. 记录重大事件记忆与大事记
  const memText = `太子太保王甯雷霆下令，以「${finalCharge}」之罪密遣锦衣卫缇骑直扑拿人，当场褫夺${origRole}${targetName}顶戴，套上五十斤铁叶重枷打入京师天牢诏狱！`;
  addMemory(world, {
    text: memText,
    about: ['husband', target.id],
    visible: 'public',
    day: world.clock?.day,
  });

  world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
  if (!world.milestones.some((m) => String(m).includes(targetName) && String(m).includes('天牢'))) {
    world.milestones.unshift(`【铁腕震肃朝纲·锁拿${targetName}下天牢诏狱】：相公官拜太子太保，以「${finalCharge}」之名密调锦衣卫缇骑革除${origRole}${targetName}官阶，锁入京师天牢诏狱候审，满朝文武莫不震悚！`);
  }

  return {
    ok: true,
    actor: target,
    charge: finalCharge,
    text: `（太子太保钧旨既下，锦衣卫缇骑四出破门拿人，铁链声震耳！当场宣读罪名「${finalCharge}」，褫夺${origRole}${targetName}顶戴公服，套上五十斤重枷，秘密押入京师天牢诏狱，绝不容其烧账串供！）`,
  };
}

/**
 * ② 天牢提审与审问逼供单一入口：逼出供词，铁证 100% 实时放入相公随身行囊
 */
export function interrogatePrisoner(world, query, { method = '诏狱严刑', actorId = '', by = 'husband' } = {}) {
  ensureCorruptOfficials(world);
  const prisonersInJail = Object.values(world.actors || {}).filter(
    (a) => a && !a.dead && a.jailed && (a.location === 'capital_prison' || a.jailed.place === 'capital_prison' || /天牢|诏狱/.test(String(world.places?.[a.location]?.name || ''))),
  );

  let target = null;
  if (actorId && world.actors?.[actorId] && !world.actors[actorId].dead) {
    target = world.actors[actorId];
    if (!target.jailed) arrestActorToPrison(world, target.name, { actorId: target.id, reason: '太保提审立案', by });
  } else {
    const q = String(query || '').trim();
    if (prisonersInJail.length === 1 && !/(钱守仁|钱郎中|周承宗|运副|马振邦|参将|卢承业|随科|裴敬之|宋延年|崔元礼)/.test(q)) {
      target = prisonersInJail[0];
    } else {
      for (const p of prisonersInJail) {
        if (q.includes(p.name) || (p.formerRole && q.includes(p.formerRole)) || (p.role && q.includes(p.role))) {
          target = p;
          break;
        }
      }
    }
    if (!target) {
      const candidate = findTargetOfficial(world, query);
      if (candidate) {
        arrestActorToPrison(world, candidate.name, { actorId: candidate.id, reason: '太保提审立案', by });
        target = candidate;
      } else if (prisonersInJail.length > 0) {
        target = prisonersInJail[0];
      } else {
        return { ok: false, error: '诏狱铁栅内眼下并无可供提审的要犯，请先拿办涉案官员下狱！' };
      }
    }
  }

  world.items = world.items || {};
  const dayNow = Number(world.clock?.day) || 1;
  const targetId = target.id;
  const targetName = target.name;
  const itemsGranted = [];
  let confessionSpeech = '';

  const grantEv = (item) => {
    const existed = itemsOf(world, 'husband').some((it) => it && it.name === item.name);
    if (!existed) {
      addItem(world, item);
      itemsGranted.push(item.name);
    } else {
      itemsGranted.push(item.name);
    }
  };

  if (targetId === 'qian_shouren') {
    grantEv({
      name: '《户部通仓·钱守仁侵吞十八万两漕粮暗账》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱·钱守仁画押供出',
      day: dayNow,
      note: '户部管粮郎中钱守仁在诏狱画押供出之通仓陈粮顶账底册，详载十八万两漕粮银去向：五成直入首辅崔元礼相府，三成归户部尚书卢承业！',
    });
    confessionSpeech = '【钱守仁】：（瘫跪血砖，哆嗦按印）“太保爷饶命！通仓十八万两霉粮亏空，真不是小的独吞！每季折银都有五成抬进了崔阁老府里，三成孝敬了卢尚书……账册就埋在城西粮栈地窖，小的全招了！”';
  } else if (targetId === 'zhou_chengzong') {
    grantEv({
      name: '《两淮盐运司·周承宗私贩官盐二十五万两分赃册》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱·周承宗画押供出',
      day: dayNow,
      note: '盐运司运副周承宗画押供出之两淮私盐红白双账，明列崔家门生倒卖官盐引、每年孝敬崔相府二十五万两之盐商名录与银票编号！',
    });
    confessionSpeech = '【周承宗】：（面如死灰，颤抖画押）“太保大人开恩！两淮盐引本就是崔相爷一手批的私票，下官不过是替相府收银子的白手套，这本分赃红账连着十二家大盐商和相府管家的签押全在里头！”';
  } else if (targetId === 'ma_zhenbang') {
    grantEv({
      name: '《京营参将马振邦私藏·崔府密调京营手书》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱·马振邦画押供出',
      day: dayNow,
      note: '京营参将马振邦在诏狱招认并起获之首辅崔元礼亲笔密信，命其暗中掌控京营三千甲士以备宫变抗旨，乃铁板钉钉的谋逆大罪铁证！',
    });
    confessionSpeech = '【马振邦】：（浑身冷汗，叩头如捣蒜）“大帅饶命！末将糊涂，收了崔相府三万两安家银，答应替他盯住京营西营三千兵马！崔元礼亲笔写给末将的密调手书还缝在末将铁甲夹层里，足以定他谋逆死罪！”';
  } else if (targetId === 'suike' || /随科/.test(targetName)) {
    grantEv({
      name: '《沈家旧案·户部亏空二百万两私账暗册》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱·户部侍郎随科逼供画押',
      day: dayNow,
      note: '户部侍郎随科在诏狱大刑拷讯后亲笔画押招供之机密铁证！详录当年崔元礼与户部侵吞两淮盐税漕银二百万两、私改账目陷害沈侍郎之全部手抄底账与分赃明细！',
    });
    grantEv({
      name: '《随科亲笔画押认罪血书供状》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱公案',
      day: dayNow,
      note: '随科在锦衣卫诏狱刑讯公案前亲手按血手印之招认供词，逐字招认受首辅崔元礼密令陷害沈侍郎、侵吞军饷之全部罪状。',
    });
    confessionSpeech = '【随科】：（披头散发跪倒血砖，哭嚎叩首）“太保大人饶命！当年沈侍郎根本没有亏空，是崔阁老逼小的篡改户部总账，那二百万两漕银全被崔府门阀私分了，小的全招了！”';
  } else if (targetId === 'peijingzhi' || targetId === 'songyannian' || /吏部/.test(target.formerRole || target.role || '')) {
    grantEv({
      name: '《吏部文选司·卖官鬻爵十三省崔党名录》',
      kind: '证据',
      holder: 'husband',
      from: `京师天牢诏狱·${targetName}画押供出`,
      day: dayNow,
      note: `${targetName}在诏狱画押招认之文选司卖官暗档，详列崔党安插在江南江北十三省的所有门生故吏名单与受贿明细。`,
    });
    confessionSpeech = `【${targetName}】：（脸色惨白，颤抖按上朱红手印）“下官全招了……吏部文选司每岁缺员皆按崔阁老定价贩卖，十三省崔党暗线名录尽在此册，全凭太保大人发落！”`;
  } else if (targetId === 'luchengye') {
    grantEv({
      name: '《户部度支司·克扣江南水师军饷底单》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱·卢承业招供画押',
      day: dayNow,
      note: '户部尚书卢承业画押呈缴之克扣大军粮饷底单，明载兵部实发五万大军粮饷被相党层层抽走七成入相府私库之罪状。',
    });
    confessionSpeech = '【卢承业】：（瘫坐痛哭）“太保爷明察！江南大军粮饷全是相党每月抽走七成，账簿在此，下官签字画押，只求保全家小性命！”';
  } else if (targetId === 'cuiyuanli') {
    grantEv({
      name: '《首辅崔元礼结党谋逆·百官分肥总账与血供》',
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱·崔元礼画押认罪',
      day: dayNow,
      note: '当朝首辅崔元礼在铁证如山面前彻底崩盘画押之总供状，自认二十年来把持内阁、诬陷沈侍郎、私吞盐漕、勾结京营图谋不轨之滔天大罪！',
    });
    confessionSpeech = '【崔元礼】：（发冠散落，老泪纵横，终在血供上画押）“成王败寇……王甯，老夫输在你和年轻皇帝联手这步棋上！二十年相党总账尽在此，要杀要剐，悉听尊便！”';
  } else {
    grantEv({
      name: `《${targetName}亲笔画押认罪口供卷宗》`,
      kind: '证据',
      holder: 'husband',
      from: '京师天牢诏狱提审',
      day: dayNow,
      note: `${targetName}在太子太保威势前认罪画押之供状文卷，罪证确凿，立案存底。`,
    });
    confessionSpeech = `【${targetName}】：（跪地哀告，颤抖画押）“小的罪该万死，所犯「${target.jailed?.charge || '贪赃枉法'}」诸罪尽皆招认，全凭太保大人裁决！”`;
  }

  target.jailed = target.jailed || { place: 'capital_prison', day: dayNow, hour: world.clock?.hour || 0 };
  target.jailed.interrogated = true;
  target.jailed.withoutEvidence = false;
  target.confessed = true;

  addMemory(world, {
    text: `太子太保王甯亲临天牢诏狱提审${targetName}，迫其画押认罪，当场起获【${itemsGranted.join('、')}】收入随身行囊！`,
    about: ['husband', target.id],
    visible: 'private',
    day: dayNow,
  });
  syncAutoChronicle(world);

  return {
    ok: true,
    actor: target,
    items: itemsGranted,
    speech: confessionSpeech,
    text: `（诏狱刑讯室内烛火阴森，千户端上供状。在相公威严审讯下，${targetName}心理防线彻底瓦解，画押招供！）\n\n${confessionSpeech}\n\n【随身行囊已入账】：\n${itemsGranted.map((n) => `• ${n}`).join('\n')}`,
  };
}

/**
 * 判定天牢面对面审讯对话中，犯人是否已吐露实质供词，或相公明确喝令录供/画押
 */
export function detectConfessionFromDialogue(sayText = '', replyText = '') {
  const say = String(sayText || '').trim();
  const rep = String(replyText || '').trim();
  if (!rep) return { shouldRecord: false, forced: false };

  // 1. 相公亲口喝令录供、画押、按手印、立卷归档
  const forcedByHusband = /(?:录供|记下来|记录在案|记入供状|签字画押|按手印|画押|立卷|留作供词|做成供词|把这话记下)/.test(say);
  if (forcedByHusband) {
    return { shouldRecord: true, forced: true };
  }

  // 2. 犯人回复正文出现实质招供 / 供出幕后主使 / 认罪吐露赃款或密谋线索
  const confessRe = /(?:我招|全招|全都招|小的招|下官招|老奴招|奴婢招|老夫招|招认|全都交代|一五一十|不敢再瞒|实话实说|签字画押|按手印|供出|幕后主使|背后主使|是.{1,8}(?:指使|授意|命我|逼我|叫我|吩咐)|收了.{0,12}(?:银|两|贿)|私分|贪墨|陷害|确实是我|罪该万死|账册.{0,8}(?:藏在|埋在|就在)|递话给太后|往太后跟前递话|勾结)/;
  const hardDenyRe = /(?:绝无此事|实在冤枉|不曾做过|莫须有|不知情|冤枉啊)/;
  if (confessRe.test(rep)) {
    return { shouldRecord: true, forced: false };
  }
  if (hardDenyRe.test(rep)) {
    return { shouldRecord: false, forced: false };
  }
  return { shouldRecord: false, forced: false };
}

/**
 * ②-B 天牢面对面亲审实时录供单一写入口
 * 将犯人在对话中亲口说出的真实供词整理为《天牢亲审供状·XXX亲口招供录》存入相公随身行囊（支持多轮追加续录）
 */
export function recordPrisonConfession(world, actorId, { sayText = '', replyText = '' } = {}) {
  const target = world?.actors?.[actorId];
  if (!target || target.dead || !target.jailed) {
    return { ok: false, error: '该人物并非天牢在押犯人' };
  }
  const dayNow = Number(world.clock?.day) || 1;
  const targetName = String(target.name || actorId);

  // 清洗犯人亲口供词原文（保留说话核心，去首部角色标签，限长 160 字）
  let cleanQuote = String(replyText || '')
    .replace(/^【[^】\n]{1,20}】[:：]?\s*/, '')
    .replace(/\n+/g, ' ')
    .trim();
  if (!cleanQuote) return { ok: false, error: '供词为空' };
  if (cleanQuote.length > 160) cleanQuote = `${cleanQuote.slice(0, 158)}…`;

  target.jailed.confessionQuotes = Array.isArray(target.jailed.confessionQuotes) ? target.jailed.confessionQuotes : [];
  // 防止同段原话重复录两遍
  const quoteSig = cleanQuote.slice(0, 32);
  const alreadyHasQuote = target.jailed.confessionQuotes.some((q) => String(q.text || '').slice(0, 32) === quoteSig);
  if (alreadyHasQuote) {
    return { ok: false, duplicate: true };
  }

  target.jailed.confessionQuotes.push({
    day: dayNow,
    question: String(sayText || '').slice(0, 60),
    text: cleanQuote,
    at: Date.now(),
  });
  if (target.jailed.confessionQuotes.length > 8) {
    target.jailed.confessionQuotes = target.jailed.confessionQuotes.slice(-8);
  }

  target.jailed.interrogated = true;
  target.jailed.withoutEvidence = false;
  target.confessed = true;

  const certName = `《天牢亲审供状·${targetName}亲口招供录》`;
  const allQuotesNote = target.jailed.confessionQuotes
    .map((q, idx) => `【第${idx + 1}供·第${q.day}日】${q.text}`)
    .join('\n');

  const husbandItems = itemsOf(world, 'husband');
  const existingItem = husbandItems.find((it) => it && it.name === certName);
  let isAppend = false;
  if (existingItem) {
    existingItem.note = `太子太保王甯亲临天牢诏狱面对面过堂审讯${targetName}（罪名：${target.jailed.charge || '待定'}），诏狱书吏逐字录下之亲口供词并按红指印：\n${allQuotesNote}`;
    existingItem.day = dayNow;
    existingItem.presentedToEmperor = false; // 审出新供词，允许再次呈递御前
    isAppend = true;
  } else {
    addItem(world, {
      name: certName,
      kind: '证据',
      holder: 'husband',
      from: `京师天牢诏狱·太保亲审${targetName}画押录供`,
      day: dayNow,
      note: `太子太保王甯亲临天牢诏狱面对面过堂审讯${targetName}（罪名：${target.jailed.charge || '待定'}），诏狱书吏逐字录下之亲口供词并按红指印：\n${allQuotesNote}`,
    });
  }

  addMemory(world, {
    text: `第${dayNow}日，相公亲临天牢面对面提审${targetName}，录得亲口供词：「${cleanQuote.slice(0, 80)}」，已归卷${certName}收入随身行囊。`,
    about: ['husband', target.id],
    visible: 'private',
    kind: 'major',
    day: dayNow,
  });

  const roundNo = target.jailed.confessionQuotes.length;
  const notice = isAppend
    ? `【诏狱书吏续录供词】已将${targetName}方才亲口招供（第 ${roundNo} 供）追加归卷至${certName}，随时可点「⚖️ 天牢刑律」拍案定罪或呈递御前！`
    : `【诏狱书吏录供画押】已将${targetName}方才亲口招供逐字录成${certName}按印归卷、收入随身行囊！您可继续深挖追问，或点「⚖️ 天牢刑律」亲手拍案定罪！`;

  return {
    ok: true,
    isAppend,
    roundNo,
    certName,
    quote: cleanQuote,
    actorName: targetName,
    notice,
  };
}

/**
 * ③ 锦衣卫抄家没产单一入口（有证无证皆可抄！七成充朝廷国库、三成赏军饷入相公公账流水）
 */
export function confiscateEstate(world, query, { charge = '', actorId = '', by = 'husband' } = {}) {
  const target = findTargetOfficial(world, query, { actorId, includeDead: true });
  if (!target) {
    return { ok: false, error: '未查明抄家目标，未能查封府邸' };
  }
  if (target.id === 'husband' || target.id === 'emperor') {
    return { ok: false, error: '不可查抄此人府邸' };
  }
  if (target.estateConfiscated) {
    return { ok: false, error: `${target.name}府邸早已被锦衣卫查封抄没，家产尽归国库与军饷，无须重抄。` };
  }

  const dayNow = Number(world.clock?.day) || 1;
  const hourNow = Number(world.clock?.hour) || 0;
  const targetName = target.name;
  const origRole = target.formerRole || target.role || '官员';
  const finalCharge = String(charge || target.jailed?.charge || target.verdict?.charge || '贪墨国帑·结党营私').trim();

  // 按官阶或预设估值核算抄家银两
  let totalSilver = ESTATE_VALUE_MAP[target.id] || 0;
  if (!totalSilver) {
    if (/尚书|首辅|巡抚|侍郎|总兵/.test(origRole)) totalSilver = 3200;
    else if (/郎中|运副|参将|知府|都司/.test(origRole)) totalSilver = 1800;
    else if (/知县|主簿|典吏|掌柜|东家/.test(origRole)) totalSilver = 600;
    else totalSilver = 260;
  }

  const toTreasury = round2(totalSilver * 0.7); // 七成充朝廷国库
  const toHusband = round2(totalSilver - toTreasury); // 三成拨作太保军饷与王府公账

  // 1. 充入朝廷国库
  world.court = world.court || {};
  world.court.treasury = world.court.treasury || { silver: 0 };
  world.court.treasury.silver = round2((Number(world.court.treasury.silver) || 0) + toTreasury);
  world.court.treasury.lastIncome = round2((Number(world.court.treasury.lastIncome) || 0) + toTreasury);

  // 2. 三成拨入相公公账与财务流水
  world.assets = world.assets || { silver: 0, properties: [] };
  world.assets.silver = round2((Number(world.assets.silver) || 0) + toHusband);
  world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
  world.ledger.push({
    day: dayNow,
    hour: hourNow,
    delta: toHusband,
    title: `抄没${targetName}家产·军饷提成（总抄${totalSilver}两，七成充国库）`,
    by,
    balance: world.assets.silver,
    category: '抄家充公',
  });

  // 3. 标记已抄家并清零贪官私财
  target.money = 0;
  target.estateConfiscated = {
    day: dayNow,
    totalSilver,
    toTreasury,
    toHusband,
    charge: finalCharge,
  };

  // 4. 抄家同时起获《查抄清册》入相公随身行囊
  const inventoryName = `《锦衣卫查抄${targetName}府邸家产清册（共${totalSilver}两）》`;
  addItem(world, {
    name: inventoryName,
    kind: '卷宗',
    holder: 'husband',
    from: '锦衣卫查封抄家清点',
    day: dayNow,
    note: `以「${finalCharge}」之罪查抄原${origRole}${targetName}府邸，共抄没现银珍宝折白银 ${totalSilver} 两：${toTreasury} 两解送朝廷户部国库，${toHusband} 两拨充太子太保军饷公账。`,
  });

  // 5. 记忆与大事记
  addMemory(world, {
    text: `太子太保王甯奉旨遣锦衣卫查封抄没${origRole}${targetName}府邸，共抄出贪墨银两 ${totalSilver} 两（七成 ${toTreasury} 两充国库，三成 ${toHusband} 两充王府军饷），满城百姓拍手称快！`,
    about: ['husband', target.id],
    visible: 'public',
    day: dayNow,
  });

  world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
  world.milestones.unshift(`【抄家充公·查封${targetName}府邸】：以「${finalCharge}」查抄原${origRole}${targetName}全部家产，起获白银 ${totalSilver} 两，七成入国库、三成充太保军饷！`);

  return {
    ok: true,
    actor: target,
    totalSilver,
    toTreasury,
    toHusband,
    inventoryName,
    text: `（锦衣卫缇骑封条贴满${targetName}府邸朱门！清点地窖金银古玩共计折银 ${totalSilver} 两：\n• 七成（${toTreasury} 两）已装车解送朝廷户部国库，解陛下燃眉之急；\n• 三成（${toHusband} 两）已拨入相公王府军饷公账；\n• ${inventoryName} 已存入相公随身行囊！）`,
  };
}

/**
 * ④ 审判与量刑单一入口（支持斩立决 / 流放三千里 / 终身监禁 / 革职削籍；无证据也可直接安罪名强判！）
 */
export function sentencePrisoner(world, query, { penalty = 'execute', charge = '', actorId = '', by = 'husband' } = {}) {
  const target = findTargetOfficial(world, query, { actorId });
  if (!target) {
    return { ok: false, error: '未查明受审目标，未能宣判' };
  }
  if (target.id === 'husband' || target.id === 'emperor') {
    return { ok: false, error: '不可对此人宣判行刑' };
  }
  if (target.dead) {
    return { ok: false, error: `${target.name}业已伏法身死` };
  }

  const spec = PENALTY_SPECS[penalty] || PENALTY_SPECS.execute;
  const dayNow = Number(world.clock?.day) || 1;
  const targetName = target.name;
  const origRole = target.formerRole || target.role || '官员';
  const finalCharge = String(charge || target.jailed?.charge || '结党营私·太保钦定重罪').trim();
  const hasEvidence = Boolean(target.confessed || target.jailed?.interrogated);

  // 先确保其官缺彻底褫夺空置
  if (!target.formerRole) target.formerRole = origRole;
  for (const [, off] of Object.entries(world.court?.offices || {})) {
    if (off && off.holder === target.id) {
      off.vacant = true;
      off.formerHolder = target.id;
      off.holder = null;
    }
  }

  let outcomeLine = '';
  if (spec.key === 'execute') {
    target.dead = true;
    target.deadDay = dayNow;
    target.deadReason = `以「${finalCharge}」奉太子太保法旨斩立决`;
    delete target.jailed;
    outcomeLine = `（诏狱刑场黑幡招展，相公掷下朱红令箭！宣读罪状「${finalCharge}」，刽子手鬼头大刀寒光乍现，原${origRole}${targetName}当场枭首正法，悬首示众！）`;
  } else if (spec.key === 'exile') {
    target.exiled = { day: dayNow, to: '宁古塔边疆充军', charge: finalCharge };
    target.role = `发配充军罪犯·原${origRole}`;
    target.location = 'exile_frontier';
    delete target.jailed;
    outcomeLine = `（堂前惊堂木一拍！宣判原${origRole}${targetName}犯「${finalCharge}」，革去一切官阶功名，刺面发配宁古塔流放三千里充军，永世不得回京！）`;
  } else if (spec.key === 'imprison') {
    ensureCapitalPrisonPlace(world);
    target.role = `天牢重犯·原${origRole}`;
    target.jailed = {
      place: 'capital_prison',
      day: dayNow,
      hour: world.clock?.hour || 0,
      reason: finalCharge,
      charge: finalCharge,
      by,
      interrogated: hasEvidence,
      permanent: true,
    };
    moveActor(world, target.id, 'capital_prison', 'world', '判处天牢终身监禁');
    outcomeLine = `（惊堂木震响！宣判原${origRole}${targetName}犯「${finalCharge}」，打入京师天牢诏狱深牢终身监禁，铁链锁身，永无天日！）`;
  } else {
    target.dismissed = { day: dayNow, charge: finalCharge };
    target.role = `削籍庶民·原${origRole}`;
    delete target.jailed;
    if (world.places?.capital_street) {
      moveActor(world, target.id, 'capital_street', 'world', '革职削籍逐出官署');
    }
    outcomeLine = `（相公朱笔一勾！宣判原${origRole}${targetName}犯「${finalCharge}」，即刻革职削籍、追缴告身，贬为庶民永不叙用！）`;
  }

  target.verdict = {
    penalty: spec.key,
    penaltyLabel: spec.label,
    charge: finalCharge,
    hasEvidence,
    day: dayNow,
    proclaimed: false,
  };

  // 政治真实后果落地：有铁证则满朝心服+民心大涨；无证强安罪名同样彻底除恶，百官惊惧股栗，清流微词
  let politicalNote = '';
  if (hasEvidence) {
    world.reputation = Math.min(100, (Number(world.reputation) || 50) + 5);
    politicalNote = '（铁证如山、程序严明，朝野士绅莫不称颂太保明断！）';
  } else {
    world.reputation = Math.max(0, (Number(world.reputation) || 50) - 2);
    // 百官对相公敬畏恐慌大增，再无人敢阳奉阴违
    for (const a of Object.values(world.actors || {})) {
      if (a && !a.dead && a.faction === 'chancellor' && a.relations?.husband) {
        a.relations.husband.fear = Math.min(100, (Number(a.relations.husband.fear) || 50) + 15);
      }
    }
    politicalNote = '（虽未等铁证齐备，然相公手握尚方宝剑强安罪名雷霆定谳，绝不纵虎归山！崔党余孽闻风股栗，都察院清流私下微词却无人敢忤逆太保威势！）';
  }

  addMemory(world, {
    text: `太子太保王甯当堂审结原${origRole}${targetName}案，定罪「${finalCharge}」，判处【${spec.label}】${hasEvidence ? '（铁证如山）' : '（太保钦定强裁，震慑朝堂）'}！`,
    about: ['husband', target.id],
    visible: 'public',
    day: dayNow,
  });

  world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
  world.milestones.unshift(`【朝堂明正典刑·${targetName}${spec.label}】：相公审定原${origRole}${targetName}「${finalCharge}」重罪，立判【${spec.label}】，朝野震动！`);

  return {
    ok: true,
    actor: target,
    penalty: spec.key,
    penaltyLabel: spec.label,
    charge: finalCharge,
    hasEvidence,
    text: `${outcomeLine}\n${politicalNote}`,
  };
}

/**
 * 兼容旧入口：天牢处决斩立决（内部统一收口至 sentencePrisoner）
 */
export function executePrisoner(world, query, { charge = '', actorId = '', by = 'husband' } = {}) {
  const prisonersInJail = Object.values(world.actors || {}).filter(
    (a) => a && !a.dead && a.jailed && (a.location === 'capital_prison' || a.jailed.place === 'capital_prison'),
  );
  let resolvedId = actorId;
  if (!resolvedId) {
    const q = String(query || '').trim();
    const hit = prisonersInJail.find((p) => q.includes(p.name) || (p.role && q.includes(p.role)))
      || (prisonersInJail.length === 1 ? prisonersInJail[0] : null)
      || findTargetOfficial(world, q);
    if (!hit) return { ok: false, error: '天牢内未找到所指要犯，未能行刑' };
    resolvedId = hit.id;
  }
  return sentencePrisoner(world, query, { penalty: 'execute', charge, actorId: resolvedId, by });
}

/**
 * ⑤ 明发上谕·发布罪行公告公示天下单一入口（降天下民怨、涨相公与天子声望、重创崔党、刷屏风闻）
 */
export function proclaimCrimeNotice(world, { actorId = '', by = 'husband' } = {}) {
  const dayNow = Number(world.clock?.day) || 1;
  // 搜集所有已判刑、已抄家、或在押待审的官员罪状
  const candidates = Object.values(world.actors || {}).filter((a) => {
    if (!a) return false;
    if (actorId && a.id !== actorId) return false;
    return Boolean(a.verdict || a.estateConfiscated || a.jailed);
  });

  if (candidates.length === 0) {
    return { ok: false, error: '眼下尚无已拿下、抄家或判刑的贪官卷宗可供张榜公示，请先抓人办案！' };
  }

  const lines = [];
  let totalConfiscated = 0;
  for (const a of candidates) {
    const role = a.formerRole || a.role || '官员';
    const charge = a.verdict?.charge || a.estateConfiscated?.charge || a.jailed?.charge || '贪墨结党';
    const pen = a.verdict?.penaltyLabel || (a.dead ? '斩立决' : (a.jailed ? '天牢收监候审' : '查办'));
    const est = a.estateConfiscated ? `，抄没贪银${a.estateConfiscated.totalSilver}两充国库军饷` : '';
    totalConfiscated += Number(a.estateConfiscated?.totalSilver || 0);
    lines.push(`${role}${a.name}（罪名：${charge}｜处置：${pen}${est}）`);
    if (a.verdict) a.verdict.proclaimed = true;
  }

  // 1. 全天下各州府民怨大幅下降，百姓叫好
  let calmedCities = 0;
  for (const ct of Object.values(world.cities || {})) {
    if (!ct) continue;
    ct.unrest = Math.max(0, Math.round((Number(ct.unrest) || 0) - 8));
    calmedCities += 1;
  }

  // 2. 相公声望大涨 + 天子威望巩固 + 崔党大损
  world.reputation = Math.min(100, (Number(world.reputation) || 50) + 10);
  if (world.factions?.chancellor) {
    world.factions.chancellor.relation = Math.max(-100, (Number(world.factions.chancellor.relation) || 0) - 30);
  }

  // 3. 写入全城风闻 rumors，让市井百姓与百官都在议论
  world.rumors = Array.isArray(world.rumors) ? world.rumors : [];
  world.rumors.push({
    id: `rumor_purge_${Date.now()}`,
    text: `天子萧景隆与太子太保王甯联手朱批明发上谕，张榜天下公示贪官罪状：${lines.slice(0, 3).join('；')}，百姓奔走相告，大快人心！`,
    day: dayNow,
    reach: 100,
    about: ['husband', 'emperor', ...candidates.map((c) => c.id)],
  });

  // 4. 榜文副本入相公随身行囊
  const noticeTitle = `《大乾天子朱批·清党安民罪行天下榜文（第${dayNow}日）》`;
  addItem(world, {
    name: noticeTitle,
    kind: '敕牒',
    holder: 'husband',
    from: '紫禁城御前明发上谕',
    day: dayNow,
    note: `公示天下之朱批罪状榜文：${lines.join('；')}。各州府张贴布告，民心大振！`,
  });

  addMemory(world, {
    text: `相公与天子萧景隆联手明发朱批上谕，向全天下张榜公示贪官罪状（${lines.join('；')}），天下 ${calmedCities} 座州府民怨大消，民心沸腾归附，朝堂百官震慑！`,
    about: ['husband', 'emperor'],
    visible: 'public',
    day: dayNow,
  });

  world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
  world.milestones.unshift(`【明发上谕·罪行公示天下】：相公与陛下联手张榜公布${candidates.map((c) => c.name).join('、')}贪墨罪状${totalConfiscated > 0 ? `及抄没银两 ${totalConfiscated} 两` : ''}，血溅朝堂而安抚民间，天下民心大振！`);

  return {
    ok: true,
    count: candidates.length,
    calmedCities,
    totalConfiscated,
    text: `（【明发上谕·天下张榜公告】紫禁城午门鼓声雷动，天子萧景隆亲笔朱批，将${candidates.map((c) => c.name).join('、')}的贪墨罪状逐条刊刻黄榜，八百里加急张贴大乾 ${calmedCities} 座州府城门！\n\n【榜文摘要】：\n${lines.map((l) => `• ${l}`).join('\n')}\n\n天下百姓拍手称颂，各州府民怨大降，相公声望涨至 ${world.reputation}，朝堂崔党人心惶惶！）`,
  };
}

/**
 * ⑥ 落实天子乾清宫密议：明日早朝头一道圣旨升老丈人杨慎之为「户部右侍郎」
 */
export function promoteYangShenzhi(world) {
  const yang = world.actors?.yangshenzhi;
  if (!yang) {
    return { ok: false, error: '未在账本中找到临江知府杨慎之' };
  }
  const dayNow = Number(world.clock?.day) || 1;
  const already = Boolean(world.flags?.yangPromotedRevenueDeputy);

  yang.role = '户部右侍郎（兼督江南盐漕）';
  yang.title = '户部右侍郎';
  yang.rank = '正三品';
  yang.faction = 'husband';
  yang.office = 'revenue_deputy';
  if (yang.relations?.husband) {
    yang.relations.husband.trust = Math.min(100, Math.max(92, Number(yang.relations.husband.trust) || 85));
  }

  world.court = world.court || {};
  world.court.offices = world.court.offices || {};
  world.court.offices.revenue_deputy = {
    title: '户部右侍郎',
    rank: '正三品',
    category: 'civil',
    holder: 'yangshenzhi',
    holderName: '杨慎之',
    faction: 'husband',
    vacant: false,
    assignedDay: dayNow,
    desc: '天子早朝头一道圣旨特擢，总督户部江南财税盐漕，清查世家隐田漏税。',
  };

  world.flags = world.flags || {};
  world.flags.yangPromotedRevenueDeputy = true;

  addItem(world, {
    name: '《天子早朝敕命·擢升杨慎之为户部右侍郎圣旨》',
    kind: '敕牒',
    holder: 'husband',
    from: '当今天子萧景隆御笔朱批',
    day: dayNow,
    note: '奉天承运皇帝诏曰：原临江知府杨慎之清正精明，特擢为正三品户部右侍郎，专责清理江南税赋、疏通漕运并弹压世家，钦此！',
  });

  if (!already) {
    addMemory(world, {
      text: '天子萧景隆兑现乾清宫密约，早朝头一道发旨擢升相公岳父杨慎之为正三品【户部右侍郎】，专责清江南税、通漕运、制世家，王党正式扎根户部中枢！',
      about: ['husband', 'emperor', 'yangshenzhi', 'yangzhenhua'],
      visible: 'public',
      day: dayNow,
    });
    world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
    world.milestones.unshift('【早朝特旨·岳父杨慎之荣升户部右侍郎】：天子萧景隆早朝头一道降旨，破格擢升原临江知府杨慎之为正三品户部右侍郎，督办江南清税通漕、压制世家，相公岳父执掌户部要津！');
  }

  return {
    ok: true,
    actor: yang,
    text: '（【早朝圣旨下达】天子萧景隆践约，早朝头一道明发朱批敕命：破格擢升老丈人杨慎之为正三品【户部右侍郎】，专司清理江南税赋、疏通漕运、弹压地方世家！《擢升户部右侍郎圣旨》已入囊，王党正式握住户部实权！）',
  };
}

/**
 * 单一口径判定一件随身行囊物品是否属于朝堂/刑律铁证（供呈递与面板共用，杜绝 8 件 vs 10 件口径分裂）
 */
function isCourtEvidenceItem(it) {
  if (!it) return false;
  return (
    it.kind === '证据'
    || it.kind === '卷宗'
    || /沈家旧案|随科|私账暗册|暗账|分赃|供状|认罪|口供|查抄|密调京营|卖官鬻爵|名录|榜文/.test(String(it.name || ''))
  );
}

/**
 * 乾清宫御前呈递铁证：面圣平反沈家旧案 & 呈交清党铁证（带已呈御览闭环标记，杜绝重复呈递）
 */
export function presentEvidenceToEmperor(world) {
  const husbandItems = itemsOf(world, 'husband');
  const allEvidence = Array.isArray(husbandItems)
    ? husbandItems.filter(isCourtEvidenceItem)
    : [];

  if (allEvidence.length === 0) {
    return { ok: false, error: '随身行囊中尚无贪墨与谋逆铁证文卷，请先下诏狱提审或锦衣卫抄家起获证物。' };
  }

  const unpresented = allEvidence.filter((it) => !it.presentedToEmperor);
  if (unpresented.length === 0) {
    return {
      ok: true,
      alreadyPresented: true,
      evidenceCount: 0,
      text: '（行囊中现有铁证均已呈递乾清宫御览留档，沈家旧案业已昭雪平反。日后提审抄家再获新证，方可再次面圣呈奏。）',
    };
  }

  const dayNow = Number(world.clock?.day) || 1;
  for (const it of unpresented) {
    it.presentedToEmperor = true;
    it.presentedDay = dayNow;
  }

  world.flags = world.flags || {};
  const firstVindication = !world.flags.shenFamilyVindicated;
  world.flags.shenFamilyVindicated = true;
  world.flags.lastEvidencePresentedDay = dayNow;

  const msTitle = '【乾清宫呈递铁证·天子下旨彻底昭雪沈家旧案】';
  world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
  if (!world.milestones.some((m) => String(m).includes('彻底昭雪沈家旧案'))) {
    world.milestones.unshift(`${msTitle}：相公于乾清宫御案前亲呈【${unpresented.slice(0, 3).map((e) => e.name).join('、')}】，当今天子萧景隆拍案大怒，当场朱批降旨：沈家当年清白无辜，特予平反昭雪，追复沈侍郎官爵谥号；崔党贪官尽数查办抄没，正妻沈婉儿沉冤得雪！`);
  }

  return {
    ok: true,
    evidenceCount: unpresented.length,
    text: firstVindication
      ? `（紫禁城·乾清宫内。相公自随身行囊中取出【${unpresented.slice(0, 4).map((e) => e.name).join('、')}】共 ${unpresented.length} 件铁证，双手呈递御案！\n天子萧景隆御览之下拍案大怒：“好一个崔元礼！贪墨军饷、私贩官盐、竟还敢暗控京营陷害忠良！太保放手去办，凡名单上之人，无论抄家、流放还是斩立决，朕一律准奏朱批，明发天下公告！”\n【以上 ${unpresented.length} 件铁证均已加盖御印留档，沈家旧案彻底昭雪平反！】）`
      : `（紫禁城·乾清宫内。相公将新起获的【${unpresented.slice(0, 4).map((e) => e.name).join('、')}】共 ${unpresented.length} 件新证呈递御案，天子朱批收档，命太保继续深挖余党！）`,
  };
}

/**
 * 为移动端「天牢诏狱 · 清党刑律」面板组装全景结构化数据
 */
export function getJusticeOverview(world, { search = '' } = {}) {
  ensureCorruptOfficials(world);
  ensureCapitalPrisonPlace(world);

  const q = String(search || '').trim();
  const formatActor = (a, isCore = false) => ({
    id: a.id,
    name: a.name || a.id,
    role: a.role || '城中人',
    formerRole: a.formerRole || a.role || '',
    faction: a.faction || '',
    city: a.city || '京城',
    place: world.places?.[a.location]?.name || a.location || '未知',
    dead: Boolean(a.dead),
    exiled: Boolean(a.exiled),
    dismissed: Boolean(a.dismissed),
    jailed: a.jailed || null,
    confessed: Boolean(a.confessed || a.jailed?.interrogated),
    charge: a.verdict?.charge || a.jailed?.charge || a.estateConfiscated?.charge || '',
    verdict: a.verdict || null,
    estateConfiscated: a.estateConfiscated || null,
    emperorListOrder: a.emperorListOrder || 0,
    isCore,
    desc: String(a.desc || '').slice(0, 90),
  });

  // 1. 崔党核心清查池（在逃/在任待拿办者优先，保留状态展示）
  const coreTargets = CORE_PURGE_IDS
    .map((id) => world.actors?.[id])
    .filter(Boolean)
    .map((a) => formatActor(a, true));

  // 2. 若用户输入搜索词，支持搜全天下任意活着的官员或 NPC（自由安罪名抓捕！）
  let searchResults = [];
  if (q) {
    searchResults = Object.values(world.actors || {})
      .filter((a) => a && !a.dead && a.id !== 'husband' && a.id !== 'emperor' && a.name
        && (String(a.name).includes(q) || String(a.role || '').includes(q) || String(a.city || '').includes(q)))
      .slice(0, 20)
      .map((a) => formatActor(a, CORE_PURGE_IDS.includes(a.id)));
  }

  // 3. 当前在押天牢犯人
  const prisoners = Object.values(world.actors || {})
    .filter((a) => a && !a.dead && a.jailed)
    .map((a) => formatActor(a, CORE_PURGE_IDS.includes(a.id)));

  // 4. 已审结 / 抄家 / 斩首 / 流放 / 削籍卷宗
  const concluded = Object.values(world.actors || {})
    .filter((a) => a && (a.verdict || a.estateConfiscated || (a.dead && a.deadReason && /太保|法旨|斩/.test(a.deadReason))))
    .map((a) => formatActor(a, CORE_PURGE_IDS.includes(a.id)));

  // 5. 相公随身行囊中已起获的朝堂证据（与呈递入口统一口径，带是否已呈御览状态）
  const evidences = itemsOf(world, 'husband')
    .filter(isCourtEvidenceItem)
    .map((it) => ({
      id: it.id,
      name: it.name,
      kind: it.kind,
      note: it.note || '',
      presented: Boolean(it.presentedToEmperor),
      presentedDay: Number(it.presentedDay) || 0,
    }));
  const unpresentedEvidenceCount = evidences.filter((e) => !e.presented).length;
  const presentedEvidenceCount = evidences.length - unpresentedEvidenceCount;

  const totalConfiscatedSilver = concluded.reduce((s, a) => s + (Number(a.estateConfiscated?.totalSilver) || 0), 0);

  return {
    ok: true,
    summary: {
      prisonerCount: prisoners.length,
      concludedCount: concluded.length,
      evidenceCount: evidences.length,
      unpresentedEvidenceCount,
      presentedEvidenceCount,
      totalConfiscatedSilver: round2(totalConfiscatedSilver),
      treasurySilver: round2(Number(world.court?.treasury?.silver) || 0),
      husbandSilver: round2(Number(world.assets?.silver) || 0),
      reputation: Number(world.reputation) || 50,
      yangPromoted: Boolean(world.flags?.yangPromotedRevenueDeputy),
      shenVindicated: Boolean(world.flags?.shenFamilyVindicated),
      unproclaimedCount: concluded.filter((a) => a.verdict && !a.verdict.proclaimed).length,
    },
    chargePresets: CHARGE_PRESETS,
    penalties: Object.values(PENALTY_SPECS),
    coreTargets,
    searchResults,
    prisoners,
    concluded,
    evidences,
  };
}
