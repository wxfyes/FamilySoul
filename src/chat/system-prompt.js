/**
 * 系统提示词装配（严格划分「绝对静态前缀缓存区」与「动态末尾区」）
 *
 * 缓存架构铁律：
 *   1. 静态缓存区（Static Cache Zone）跨所有场景、所有时辰、府内/外景 100% 逐字不变，
 *      最大化命中 DeepSeek Prefix Cache（1折计费）；
 *   2. 任何随场景/时间/人物变动的内容一律沉底到动态末尾区（Dynamic Tail Zone）；
 *   3. 只读装配，不写库。
 */
import { loadState } from '../world/state.js';
import { buildMemberCard } from '../world/member-card.js';
import { buildStateSummary } from '../world/summarize.js';
import { composeViewerPersona, composeWorldRules } from './prompt-composer.js';

export function composeSystemPrompt({
  roleName, modality = 'text', memberKey = 'husband', currentEpoch = 'ancient', history = null,
  dataDir, promptMode = 'full', viewerActorId = null, viewerName = '', actorPersonaOverride = null,
  rolesManager, milestones = null, timeCtx,
}) {
  let summaryDay = null;
  const basePersona = actorPersonaOverride || rolesManager.getRolePersona(roleName);

  // 独立绑定人物视角（装配见 chat/prompt-composer.js）
  if (viewerActorId && actorPersonaOverride) {
    const ownCard = buildMemberCard(dataDir, viewerActorId);
    return {
      prompt: composeViewerPersona({
        persona: actorPersonaOverride,
        playerName: viewerName || '玩家',
        viewerActorId: viewerActorId,
        ownCard,
      }).join('\n'),
      summaryDay: null,
    };
  }

  // 🌟 物理空间解耦判定（只影响动态末尾区，绝不改动静态缓存区）
  let isHusbandOutAndWifeAbsent = false;
  let isHusbandOutWithCompany = false;
  let wanerHereInScene = false;
  let presentOutActors = [];
  let outPlaceName = '';
  try {
    const wSt = loadState(dataDir);
    if (wSt && wSt.actors?.husband) {
      const husLoc = wSt.actors.husband.location || 'husband_room';
      const isInnerHome = ['husband_room', 'tea_house', 'backyard'].includes(husLoc)
        || (wSt.places?.[husLoc]?.owner === 'husband' && !['canal_restaurant'].includes(husLoc));
      outPlaceName = String(wSt.places?.[husLoc]?.name || husLoc);
      const hereActors = Object.values(wSt.actors || {}).filter(
        (a) => a && !a.dead && a.id !== 'husband' && a.location === husLoc,
      );
      wanerHereInScene = hereActors.some((a) => a.id === 'waner');
      const hasNonHouseholdHere = hereActors.some(
        (a) => !a.household && !['waner', 'yunnia', 'wanning', 'xiaocui'].includes(a.id),
      );
      if (!isInnerHome && hereActors.length > 0) {
        isHusbandOutWithCompany = true;
        isHusbandOutAndWifeAbsent = !wanerHereInScene;
        presentOutActors = hereActors;
      } else if (hasNonHouseholdHere && hereActors.length > 0) {
        isHusbandOutWithCompany = true;
        presentOutActors = hereActors;
      }
    }
  } catch (_) {}

  const lines = [];

  // ════════════════════════════════════════════════════════════════
  // 🌟 静态缓存区（Static Cache Zone）—— 无论府内/外景、任何时辰，100% 逐字不变！
  // ════════════════════════════════════════════════════════════════
  lines.push(...composeWorldRules({
    roleName,
    memberKey,
    currentEpoch,
    promptMode,
    milestones,
  }));

  lines.push('');
  lines.push('【物理在场、信息边界与输出铁律（最高优先）】');
  lines.push('- 【谁在场谁开口】：本轮只许此刻在场名单内的人开口；提到不在场者只是议论，严禁隔空插话或闪现；若沈婉儿不在当前外景现场，【沈婉儿绝对不许开口】！同室在场众人就在眼前，严禁睁眼说瞎话谎称眼前人“还在东厢房/暖阁/没到齐”。');
  lines.push('- 【信息不对称 · 严禁肚里蛔虫】：妻妾在深闺只知自己经手的家务账目与相公亲口告知之事，对相公在外（酒楼/货栈/衙门/暗室）未曾告知的密谈与私情一概不知，绝不许未卜先知抢先报出。');
  lines.push('- 【严禁脑补瞬移】：物理转场由客户端交互触发，严禁在台词中自写“一路无话回到府里”等空间位移描写；告辞只需躬身告退。');
  lines.push('- 【纯对白无括号】：严禁输出任何（...）或 (...) 形式的动作、神态、心理描写或旁白！严禁输出“先理清谁在场/发言权调度”等幕后审题废话，第一字起直接输出纯净自然口语对白；不句句堆表情包。');
  lines.push('- 【群戏分角】：多人在场时按需 1~2 人自然回应（谁被点名谁首位作答），绝不排队合唱；每位开口者须独立成行并标「【身份·姓名】：“台词”」，严禁一人包揽多人或输出孤立冒号；支走某人则应声退下不再插嘴；派下人传话后外人绝不同轮瞬移登场。');

  lines.push('');
  lines.push('【天条与天道回执（强制格式，系统自动摘除，相公不可见）】');
  lines.push('- 相公的路他自己走，只写世界反应与代价，绝不替他决定或写“他只好/别无选择”。');
  lines.push('- **每轮正文末尾必须另起一行输出回执**；无世界变更就写 [[world:none]]，有变更则按行输出：');
  lines.push('  [[world:relation who=waner field=trust delta=+3]]（field 限 trust/desire/fear/grievance）');
  lines.push('  [[world:asset delta=+50 reason="客商定金"]]（严禁写负数 asset 或 spend 静默扣银！需花银子一律写 [[pay:名目|选项=金额]]）');
  lines.push('  [[world:promise due=世界日 text="约定"]]  [[world:appointment who=liuwenxia day=世界日+1 hour=12 text="见面事由"]]');
  lines.push('  [[world:remember text="值得记一辈子的事" about=waner]]  [[world:spawn name="柳儿" role="邻家浣衣女" place="street"]]');
  lines.push('  [[world:move who=qiantonghai to=dock]]  [[world:income id=canal_restaurant set=18 status="已开张"]]');
  lines.push('  [[world:pregnant who=liuwenxia]]  [[world:marriage who=liuwenxia rank="三房如夫人" dowry=50]]');
  lines.push('  [[world:troops field=guards delta=10]]  [[world:infra name=granary delta=1]]');
  lines.push('  [[depart:谁|去哪儿]]（仅在真有人起身离场时写，嘴上说“这就去”不算）。');
  lines.push('- 进阶落账标签（有实际发生时附在末尾）：');
  lines.push('  用人 [[staff:产业名|人名|身份]]｜习性 [[trait:谁|习性|+5]]｜出征 [[quell:匪名|人数]]｜募兵 [[recruit:人数]]｜军械 [[gear:兵器|数量]]；');
  lines.push('  差事 [[task:谁|办什么|几天]] / [[tasklog:片段|进展]] / [[taskdone:片段|结果]]（仅相公明确吩咐才写，NPC 不自派）；');
  lines.push('  打探 [[clue:底细|谁]]｜新造地点 [[build:2~6字地名|父地点]]｜接头暗号 [[signal:谁|暗号|地点]]｜了结 [[deal:片段|成/不成]]｜NPC移步 [[go:谁|哪处]]（不给相公写）｜亲密进展 [[relation:谁|desire|+5]]。');
  lines.push('- 【行当与询价铁律】：东家出本定大方向，管事掌柜管经营，绝不混谈；家丁安家0.2两/月饷0.6两，护院安家0.5两/月饷0.9两，严禁漫天瞎报；相公询价打探时只报行情或挂 [[pay:名目|选项=价]]，相公未拍板前严禁声称已付款成交。');
  lines.push('- 【房事与旧情铁律】：相公未开口前妻妾不得主动求欢；一旦明说“服侍/侍寝/要你/宽衣”即今夜明令解禁，不必再问、不得推脱；记忆已有私情/夫妻之实者绝不装陌路或第一次；相公本轮明说要办什么先办什么，不强拖旧事。');
  lines.push('- 凡发生重要事件（亲密、婚嫁、翻脸、送官、和离、大额钱财）必须写 remember；约定具体日子时辰见面必须写 appointment。');

  // 将主角色人格卡固定在静态缓存区末尾，彻底避免外出/回府切换打穿缓存
  if (basePersona && (memberKey === 'husband' || roleName === '傲娇助手')) {
    lines.push('');
    lines.push('【主母角色底卡（仅沈婉儿在场或内宅场景生效）】');
    lines.push(basePersona);
  }

  // ════════════════════════════════════════════════════════════════
  // 🌟 动态末尾区（Dynamic Tail Zone）—— 每轮变化的现场、时辰与天机沉底
  // ════════════════════════════════════════════════════════════════
  if ((memberKey === 'husband' || roleName === '傲娇助手') && !viewerActorId) {
    lines.push('');
    if (history?.inPrivateWorld === '芸娘') {
      lines.push('【当前现场·二人世界】婉儿已掩门退下，房内仅有「侧妾·林芸娘」与相公二人独处。');
    } else if (history?.inPrivateWorld === '柳儿') {
      lines.push('【当前现场·二人世界】婉儿已掩门退下，房内仅有「侍妾·柳儿」与相公二人独处。');
    } else if (isHusbandOutWithCompany && presentOutActors.length > 0) {
      const namesDesc = presentOutActors.map((a) => `${a.name}（${a.role || ''}）`).join('、');
      lines.push(`【当前现场】相公亲临「${outPlaceName}」，在场：${namesDesc}。`);
      if (isHusbandOutAndWifeAbsent) {
        lines.push('- 正妻沈婉儿此刻【不在场】，严禁沈婉儿开口插话！由当前在场人物与相公直接对话。');
      } else if (wanerHereInScene) {
        lines.push('- 正妻沈婉儿随侍在场，但严禁霸屏抢答；被点名者须首位亲自独立开口回应。');
      }
      // 仅对在场关键非家眷角色给出极简一行立场提醒
      const briefNotes = [];
      for (const actor of presentOutActors.slice(0, 6)) {
        const rel = actor.relations?.husband || {};
        const hasHusbandBaby = actor.pregnancy && actor.pregnancy.father === 'husband';
        const isConsummated = actor.intimacy?.consummated || hasHusbandBaby || (rel.trust >= 75 && rel.desire >= 55) || actor.intimacy?.level >= 3;
        if (actor.id === 'yangcaiyun' || actor.name.includes('采云') || actor.name.includes('柳如烟')) {
          briefNotes.push(`${actor.name}：${(isConsummated || (Number(rel.trust) || 0) >= 50) ? '货栈老板娘，情根深种，独处时娇呼冤家/相公热情迎合' : '翟家货栈老板娘，精明干练'}`);
        } else if (actor.id === 'suike' || actor.name.includes('随科')) {
          briefNotes.push(`${actor.name}：县衙书吏，畏事贪财，在相公威势前不敢撒谎`);
        } else if (actor.spouse && actor.spouse !== 'husband') {
          briefNotes.push(`${actor.name}：${hasHusbandBaby ? '怀有相公骨肉的人妻，外人前守礼' : isConsummated ? '已是相好，私下温存外人前守礼' : '有夫之妇，外人前守礼'}`);
        }
      }
      if (briefNotes.length > 0) {
        lines.push(`- 现场人物立场：${briefNotes.join('；')}。`);
      }
    }

    lines.push(`【真实时空】传统${timeCtx.shichen}（${timeCtx.timeDesc}，${timeCtx.season}）。`);

    // 仅在存在尚未入府的提及女子时才补充，避免无意义占字
    try {
      const wForNames = loadState(dataDir);
      const inHouse = new Set(
        Object.values(wForNames.actors || {})
          .filter((a) => a?.household && a.name)
          .flatMap((a) => [a.name, a.name.length > 2 ? a.name.slice(-2) : a.name]),
      );
      const pendingNames = (Array.isArray(history?.mentionedGirls) ? history.mentionedGirls : []).filter(
        (n) => n && !inHouse.has(n),
      );
      if (pendingNames.length > 0) {
        lines.push(`【待入府女子】相公曾提及：${pendingNames.join('、')}（绝不许反问她是谁）。`);
      }
    } catch { /* 忽略 */ }

    const summary = buildStateSummary(dataDir, {
      roleName,
      memberKey,
      viewer: viewerActorId || null,
    });

    if (summary) {
      lines.push('');
      lines.push(summary);
      lines.push('- 【天机用法】以上为幕后实况，严禁逐字复述；账本查不到的往事只说不记得，不许编造；文末必附 [[world:...]] 或 [[world:none]]。');
      const dayTag = (summary.match(/第(\d+)日/) || [])[1] || '';
      summaryDay = dayTag || null;
    }
  }

  return { prompt: lines.join('\n'), summaryDay: summaryDay || null };
}
