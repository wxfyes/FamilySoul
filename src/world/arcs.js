import { addMemory } from './memory.js';
/**
 * 个人主线 —— 每个真人角色都有自己的难关，不围着相公转
 *
 * 铁律：
 *  1. 只给「处境」，不写台词、不规定她怎么做；
 *  2. 她不上线也会推进（世界不等人在场）；
 *  3. 结局由她自己的选择 + 世界的阻力决定，代码不写死。
 */

/** 开局班底的主线种子（身份既定，命运不写死） */
const ARC_SEEDS = {
  liuwenxia: {
    title: '铺子的债',
    hook: '茶行的底下人经手的债，借契上写的是于家酒肆的名号',
    steps: [
      '钱通海的人在酒肆门口转悠，说账该结了',
      '债主上门，要拿铺子地契做抵',
      '限期三日：凑银子、还是把铺子盘出去',
      '这一步走错，酒肆就不再姓于',
    ],
  },
  yangcaiyun: {
    title: '货栈要被抽干',
    hook: '丈夫要从货栈流水里抽银填外头的窟窿',
    steps: [
      '丈夫翻账，说货栈的银子对不上',
      '他开始一趟趟往外搬货抵账',
      '货栈的老主顾开始转去别家拿货',
      '再这么下去，货栈只剩一个空架子',
    ],
  },
  zhanjing: {
    title: '衙门的脏账',
    hook: '随科在衙门里替人平账，笔笔见不得光',
    steps: [
      '上头派人来查旧账，随科夜里睡不着',
      '有人递话：这账得找个人顶下来',
      '静儿被推到台前，成了那个"顶账的人"',
      '这一步走错，她替人顶罪',
    ],
  },
  yangzhenhua: {
    title: '知府的算盘',
    hook: '知府要给大小姐定一门亲事，为的是官场上的路',
    steps: [
      '府里开始收拾嫁妆，没人问过她愿不愿意',
      '媒人上门，说的是一门"极体面"的亲事',
      '她若不肯，知府就要动怒',
      '这一步走错，她这辈子就定了',
    ],
  },
};

/**
 * 给她的"提醒"——不是任务清单，只是把选择还给她。
 * 铁律：不写"你该做什么"，只说明"你可以怎么应对，也可以不动"。
 */
export const ARC_HINT = '你可以去问、去查、去求人，也可以什么都不做——但日子会往前走。';

const DAYS_PER_STEP = 2; // 每两天推进一步，不催命也不拖沓
const DAYS_AT_EDGE = 3;  // 走到最后一步再躺 3 天，世界就替她做决定

/** 结局：分数由她自己的处境算出来，不写死 */
const ARC_OUTCOMES = {
  liuwenxia: {
    good: { text: '债主逼到门口，她硬是把铺子保住了', memory: '紫嫣顶住了债主，铺子没被抵掉' },
    bad: { text: '限期到，酒肆被抵了出去', memory: '紫嫣没能凑出银子，酒肆被钱通海的人抵走' },
  },
  yangcaiyun: {
    good: { text: '她拦住了抽银，货栈没被掏空', memory: '杨采云拦住了丈夫抽银，货栈保住了' },
    bad: { text: '货栈被搬空，只剩一个空架子', memory: '杨采云没拦住，货栈被搬空了' },
  },
  zhanjing: {
    good: { text: '脏账的事被她摘干净了', memory: '静儿从衙门的脏账里脱了身' },
    bad: { text: '她替人顶了那笔账', memory: '静儿被推出去顶了账，下了大狱' },
  },
  yangzhenhua: {
    good: { text: '这门亲事被她硬顶了回去', memory: '杨采儿抗婚成功，知府拿她没办法' },
    bad: { text: '亲事定下了，庚帖送到府里', memory: '杨采儿没能抗住，亲事被定了下来' },
  },
};

/** 她的处境分：信任、名声、兵、盟友、怨怼 */
export function resolveScore(world, actorId) {
  const a = world.actors?.[actorId];
  if (!a) return 0;
  const rel = a.relations?.husband || {};
  const f = world.forces?.[actorId] || {};
  const troops = (Number(f.guards) || 0) + (Number(f.militia) || 0) + (Number(f.army) || 0);
  const allies = (world.allies?.[actorId] || []).length;
  return (Number(rel.trust) || 0) * 0.6 + (Number(world.reputation) || 50) * 0.3 + troops * 0.02 + allies * 12 - (Number(rel.grievance) || 0) * 0.4;
}

/**
 * 到边缘还不动 → 世界替她做决定
 * @returns {{text:string, good:boolean}|null}
 */
export function resolveArc(world, actorId) {
  const arc = world.arcs?.[actorId];
  const seed = ARC_SEEDS[actorId];
  const out = ARC_OUTCOMES[actorId];
  if (!arc || !seed || arc.done) return null;
  const day = world.clock?.day ?? 1;
  // 修复死锁：旧存档缺少 atEdgeDay 时绝不可用今天 day 兜底（否则 day - day === 0 < 3 永远卡死）
  const edgeAt = Number(arc.atEdgeDay) || Number(arc.lastActiveDay) || Number(arc.sinceDay) || 1;
  const lastActive = Number(arc.lastActiveDay) || 0;
  const since = Math.max(edgeAt, lastActive);
  if (!arc.atEdge) return null;
  if (day - since < DAYS_AT_EDGE) return null;

  const good = resolveScore(world, actorId) >= 55;
  const oc = good ? out.good : out.bad;
  arc.done = true;
  arc.doneDay = day;
  arc.atEdge = false;
  arc.pendingStep = false;
  arc.outcome = oc.text;
  return { text: oc.text, memory: oc.memory, good };
}

/**
 * 状态机因果对账：将已被现实婚嫁、和离、庇护或长期边缘超期事实解决的旧主线自动圆满结案
 */
export function reconcileArcsWithWorld(world) {
  if (!world?.arcs || typeof world.arcs !== 'object') return [];
  const day = Number(world.clock?.day) || 1;
  const resolved = [];

  const finishArc = (id, outcomeText, memText) => {
    const arc = world.arcs[id];
    if (!arc || arc.done) return;
    arc.done = true;
    arc.doneDay = day;
    arc.atEdge = false;
    arc.pendingStep = false;
    arc.outcome = outcomeText;
    if (memText) addMemory(world, { text: memText, day, about: [id, 'husband'], visible: 'private' });
    resolved.push({ id, outcome: outcomeText });
  };

  // 1. 杨采儿已明媒正娶入提督王府为正室平妻 → 「知府的算盘」自然圆满尘埃落定
  const caier = world.actors?.yangzhenhua;
  if (caier && (caier.household || caier.spouse === 'husband')) {
    finishArc('yangzhenhua', '已明媒正娶入提督王府为正室·平妻，岳父杨慎之与相公翁婿同心，议亲风波早消。', '杨采儿已嫁入王府为正室平妻，当年知府议亲的算盘圆满落幕。');
  }

  // 2. 静儿已官断和离入提督王府为二房如夫人 → 「衙门的脏账」自然脱身摘净
  const jing = world.actors?.zhanjing;
  if (jing && (jing.household || jing.spouse === 'husband')) {
    finishArc('zhanjing', '已官断和离入籍提督王府为二房如夫人，与旧夫随科衙门脏账彻底割席摘净。', '静儿和离入王府，彻底摆脱了随科衙门脏账的牵连。');
  }

  // 3. 紫嫣（已怀相公骨肉或高信任）与柳如烟（相公重权庇护）若已在边缘超期 → 依真实处境分圆满结案
  const husHighRank = Boolean(world.court?.offices?.taizitaibao?.holder === 'husband' || world.court?.offices?.tiduzongbing?.holder === 'husband');
  const husWealthy = (Number(world.assets?.silver) || 0) >= 10000;

  const ziyan = world.actors?.liuwenxia;
  if (ziyan && world.arcs.liuwenxia && !world.arcs.liuwenxia.done) {
    const hasChildOrBond = Boolean(ziyan.pregnancy || ziyan.household || (Number(ziyan.relations?.husband?.trust) || 0) >= 70);
    if ((hasChildOrBond && (husHighRank || husWealthy)) || resolveArc(world, 'liuwenxia')) {
      finishArc('liuwenxia', '得提督相公威名与银两庇护，钱通海债主慑服退避，于家酒肆安稳保住。', '在相公庇护下，紫嫣稳稳保住了于家酒肆，铺子债案圆满平息。');
    }
  }

  const ruyan = world.actors?.yangcaiyun;
  if (ruyan && world.arcs.yangcaiyun && !world.arcs.yangcaiyun.done) {
    const hasBond = Boolean(ruyan.household || ruyan.intimacy?.consummated || (Number(ruyan.relations?.husband?.trust) || 0) >= 65);
    if ((hasBond && (husHighRank || husWealthy)) || resolveArc(world, 'yangcaiyun')) {
      finishArc('yangcaiyun', '仗提督府威势震慑翟家，抽银黑手被斩断，翟家货栈牢牢握回柳如烟手中。', '柳如烟借相公威势保住了翟家货栈，不再受抽银掏空之苦。');
    }
  }

  // 4. 其余任意处于边缘超期的主线统一按 resolveArc 收口
  for (const id of Object.keys(world.arcs)) {
    resolveArc(world, id);
  }
  return resolved;
}

/** 给已存在的、绑定真人的角色补上主线 */
export function ensureArcs(world) {
  world.arcs = world.arcs && typeof world.arcs === 'object' ? world.arcs : {};
  for (const [id, seed] of Object.entries(ARC_SEEDS)) {
    const actor = world.actors?.[id];
    if (!actor) continue;
    if (!world.arcs[id]) {
      // 难关总得有个出处：补一条因果（谁惹的、怎么惹的）
      try {
        const hasCause = (world.memories || []).some((m) => /于子归.*(借|名号|债)/.test(String(m?.text || '')));
        if (!hasCause && id === 'liuwenxia') {
          addMemory(world, { text: '于子归拿于家酒肆的名号向钱通海借了一笔银子，工地上赔了，债却记在铺子头上', about: ['liuwenxia', 'yujie'], visible: 'private' });
          world.clues = Array.isArray(world.clues) ? world.clues : [];
          if (!world.clues.some((c) => /于子归.*借/.test(String(c?.text || '')))) {
            world.clues.push({
              text: '于子归拿于家酒肆名号向钱通海借银，债主找的是铺子',
              day: world.clock?.day || 1,
              source: '街面风声',
              owner: 'liuwenxia',
            });
          }
        }
      } catch { /* 忽略 */ }
      world.arcs[id] = {
        title: seed.title,
        hook: seed.hook,
        stage: 0,
        pressure: 0,
        sinceDay: world.clock?.day ?? 1,
        log: [],
        done: false,
      };
    }
  }
  reconcileArcsWithWorld(world);
  return world.arcs;
}

/**
 * 每天推进一次：压力累积，到点就往前走一步，并给她本人发一条消息。
 * 只发给她自己（to=她的成员 key），相公看不到细节。
 */
export function advanceArcs(world, events, queuePush, nextEvent) {
  const arcs = ensureArcs(world);
  const day = world.clock?.day ?? 1;

  for (const [id, arc] of Object.entries(arcs)) {
    if (arc.done) continue;
    const actor = world.actors?.[id];
    if (!actor) continue;
    const seed = ARC_SEEDS[id];
    if (!seed) continue;

    arc.pressure = (Number(arc.pressure) || 0) + 1;
    if (arc.pressure < DAYS_PER_STEP) continue;
    arc.pressure = 0;
    arc.stage = Math.min((Number(arc.stage) || 0) + 1, seed.steps.length - 1);

    // 不写死下一步：标记由天道现生成（pet-service 在她在场时调模型）
    arc.pendingStep = true;
    arc.log = Array.isArray(arc.log) ? arc.log : [];
    const stepText = arc.lastStep || '（事态在往前走）';
    if (arc.log.length > 20) arc.log = arc.log.slice(-20);

    // 世界事件（公开给天道，但不写她的心理）
    if (typeof nextEvent === 'function') {
      events.push(
        nextEvent(world, {
          action: 'arc_step',
          actor: id,
          place: actor.location,
          payload: { title: seed.title, step: stepText, stage: arc.stage },
          isPublic: false,
        }),
      );
    }

    // 既推给她本人，亦在关键事态时差人向相公通报（让相公感知到世界人物的因果涌现）
    queuePush?.({
      to: id,
      reason: 'arc',
      speaker: null,
      facts: { 主线: seed.title, 眼前: stepText },
      fallback: stepText,
      force: true,
    });

    if (id === 'liuwenxia' && (arc.stage % 2 === 1 || arc.atEdge)) {
      queuePush?.({
        to: 'husband',
        reason: 'arc_report',
        speaker: '老板娘·紫嫣',
        facts: { 主线: seed.title, 眼前: stepText },
        fallback: `【老板娘·紫嫣】：相公，于家酒肆这边事态有了新动静：${stepText}。妾身心里记挂着相公，特差伙计来知会一声。`,
        force: true,
      });
    } else if (id === 'zhanjing' && (arc.stage % 2 === 1 || arc.atEdge)) {
      queuePush?.({
        to: 'husband',
        reason: 'arc_report',
        speaker: '发妻·静儿',
        facts: { 主线: seed.title, 眼前: stepText },
        fallback: `【发妻·静儿】：夫君，衙门内宅这边今日有些变动：${stepText}。静儿已暗中替夫君留心，夫君在外经营千万当心。`,
        force: true,
      });
    } else if (id === 'yangcaiyun' && (arc.stage % 2 === 1 || arc.atEdge)) {
      queuePush?.({
        to: 'husband',
        reason: 'arc_report',
        speaker: '货栈老板娘·采云',
        facts: { 主线: seed.title, 眼前: stepText },
        fallback: `【货栈老板娘·采云】：王东家，翟家货栈今日出了桩要紧事：${stepText}。东家若得空，请移步货栈一叙。`,
        force: true,
      });
    }

    // 世界没有终局：不设"最后一步"，只累积压力
    arc.atEdge = (Number(arc.stage) || 0) >= 3; // 仅用于提示"到了要紧关头"

  }
}

/** 她自己的视角里要看到的那一行 */
export function arcViewFor(world, actorId) {
  const arc = world?.arcs?.[actorId];
  const seed = ARC_SEEDS[actorId];
  if (!arc || !seed) return null;
  const step = seed.steps[Math.min(Number(arc.stage) || 0, seed.steps.length - 1)];
  return { title: seed.title, hook: seed.hook, step, stage: arc.stage, atEdge: Boolean(arc.atEdge) };
}

/** 当前这一步的文案：有推进日志用最后一条，没有就用种子的第一步 */
export function arcStepText(actorId, arc) {
  const seed = ARC_SEEDS[actorId];
  if (!seed) return '';
  const logs = Array.isArray(arc?.log) ? arc.log : [];
  if (logs.length) return String(logs[logs.length - 1]?.text || '');
  const stage = Math.min(Number(arc?.stage) || 0, seed.steps.length - 1);
  return seed.steps[stage] || seed.steps[0] || '';
}

/** 给天道的一句话提示：根据她现在的处境，说出下一步 */
export function arcStepPrompt(world, actorId) {
  const arc = world.arcs?.[actorId];
  const seed = ARC_SEEDS[actorId];
  if (!arc || !seed) return null;
  const me = world.actors?.[actorId];
  const day = world.clock?.day || 1;
  const rel = me?.relations?.husband || {};
  const wallet = Number(world.wallets?.[actorId]) || 0;
  const props = (world.assets?.properties || []).filter((x) => x && x.keeper === actorId);
  const daily = props.reduce((sum, x) => sum + (Number(x.incomePerDay) || 0), 0);
  const debts = (world.promises || []).filter((pr) => pr && pr.loan && !pr.done && pr.loan.to === actorId);
  const recent = (arc.log || []).slice(-3).map((l) => l.text).filter(Boolean).join('；');
  const clues = (world.clues || []).slice(-6).map((c) => String(c.text || '')).filter((t) => t.includes(me?.name || '')).join('；');
  return [
    `你是天道。人物：${me?.name || ''}（${me?.role || ''}），第${day}日。`,
    `她原先的难关：${seed.title}——${seed.hook}。`,
    `她现在的处境：账上${wallet.toFixed(2)}两、日入${daily.toFixed(2)}两${props.length ? '（' + props.map((x) => x.name).join('、') + '）' : ''}。`,
    debts.length ? `她还欠着：${debts.map((d) => `${d.loan.amount}两`).join('、')}。` : '她没有欠债。',
    `她对相公：信任${rel.trust ?? 50}、怨怼${rel.grievance ?? 0}。`,
    clues ? `与她有关的线索：${clues}` : '',
    recent ? `前情：${recent}。` : '',
    '要求：写一句"眼下正在逼到她眼前的事"（20~40字）。',
    '**如果原来那件事已经被解决（债被平了、人走了、事办完了），就写她眼下新的难处，不要重复旧事、不要假设旧事还在。**',
    '只写处境，不写她怎么反应，不写结局。只输出这一句。',
  ].filter(Boolean).join('\n');
}

/** NPC 也有自己的命：给他写一句眼下在逼他的事 */
export function npcArcPrompt(world, actorId) {
  const a = world?.actors?.[actorId];
  if (!a) return null;
  const day = world.clock?.day || 1;
  const rel = a.relations?.husband || {};
  const here = String(world.places?.[a.location]?.name || '');
  const arc = (world.npcArcs || {})[actorId] || {};
  const prev = arc.lastStep ? `前情（已成过去，绝不可原地复读）：${arc.lastStep}。` : '';
  return [
    `你是天道。人物：${a.name}（${a.role || ''}），第${day}日，此刻在${here}。`,
    `他手头的事：${a.activity?.text || '按部就班'}。`,
    `他对相公：信任${rel.trust ?? 30}、怨怼${rel.grievance ?? 0}。`,
    (() => {
      const mine = world.bonds?.[actorId] || {};
      const close = Object.entries(mine).filter(([, b]) => b && b.score >= 25)
        .map(([id, b]) => `${world.actors?.[id]?.name}（${b.type}）`).slice(0, 3);
      const foes = Object.entries(mine).filter(([, b]) => b && b.score <= -10)
        .map(([id, b]) => `${world.actors?.[id]?.name}（${b.type}）`).slice(0, 2);
      const parts = [];
      if (close.length) parts.push(`亲近的人：${close.join('、')}`);
      if (foes.length) parts.push(`不对付的人：${foes.join('、')}`);
      return parts.length ? `${parts.join('；')}。他的事可以跟这些人有关。` : '';
    })(),
    prev,
    '【活人驱动铁律】：每个人都是活生生的人，必须向前迈进与做事！结合前情写出他接下来的【具体行动与事态新进展】（例如化解旧困、外出揽活、营生推进、协助家人等，20~40字）。',
    '【最高禁令】：严禁原地重复前情旧词（如黑洞、掉钱等陈年旧账），事态必须向前流动！只输出这一句。',
  ].filter(Boolean).join('\n');
}
