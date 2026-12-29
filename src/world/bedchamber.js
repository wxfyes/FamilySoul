/**
 * 红绡千面 · 动态床笫与千人千面情欲引擎 (BedChamberEngine)
 *
 * 核心法则：
 * 1. 男女平权双向判定：相公找女伴，女眷找男伴，同场谁在跟谁好；
 * 2. 千人千面性格驱动：彻底拒绝模板化，每个人的动作、荤话、娇喘完全由身份与性情决定；
 * 3. 自然生命周期与优雅退场：自适应推进节奏，一旦任何一方叫停/要走立刻体贴放行，绝不硬按强来。
 */

import { addMemory } from './memory.js';
import { fulfillPendingInvite } from './admirer.js';

// 开启私密亲密意图：包含明确暗号 12345，或宽衣解带、侍寝、同房、圆房、上榻云雨等自然中文床笫欢好动作
const BED_START_RE = /(?:^|[^0-9])123456?(?:[^0-9]|$)|宽衣解带|宽衣|褪去衣衫|褪衣|脱光|脱衣侍寝|侍寝|行房|同房|圆房|上榻|上床|云雨|翻云覆雨|入帐欢好|动情欢爱|欢好|欢爱|承欢|要了你|睡了你|睡过|含口龙根|褪去亵衣|抱上榻|抱上床|推倒在榻|推倒在床|解开衣带|缠绵一番|做爱|插进去|干你|宠幸|临幸|占有你|压在身下|射进|射在|射给你|内射|破身|开苞|承宠|鱼水之欢|春宵|巫山云雨|共赴巫山/;

/**
 * 剧情回复侧事实兜底判定：
 * 当相公没打暗号而是靠自然调情循序渐进把佳人拿下，且 AI 回复正文已明确写出
 * 「事毕披衣 / 破身开苞 / 锦帐承欢 / 怀上骨肉」等既成事实描写时，触发单一落账入口 settleConsummation，
 * 彻底杜绝「明明睡了、双百好感、却漏记相好」的状态断层。
 */
export function detectConsummationFromNarrative(sayText = '', replyText = '') {
  const say = String(sayText || '');
  const rep = String(replyText || '');
  if (!rep.trim()) return false;
  // 若女方明确拒绝、推开或明确表示尚未圆房，严禁误判
  if (/(?:一把推开|坚决推开|怒斥|万万不可|尚未圆房|还未圆房|清白之身不容|岂敢越礼|滚出去|休得无礼)/.test(rep)) {
    return false;
  }
  const repEvidence = /(?:披衣起身|整理衣衫|拢好寝衣|系上衣带|穿好中衣|破了身子|刚开了苞|方才承欢|承宠|一夜春宵|云雨一番|锦帐春光|软倒在怀|喘息未定|娇喘连连|香汗淋漓|浑身酸软|酸软得厉害|身子都软了|鱼水之欢|巫山云雨)/.test(rep);
  const sayEvidence = /(?:下次来宠幸|射你|射进去|怀上.*孩子|怀上.*皇子|怀了也没事|破了你的身|睡了你|刚睡完)/.test(say);
  return repEvidence || sayEvidence;
}

// 停止私密亲密意图：包含完事、穿衣、告别离场、改日再约、歇息等全部优雅退出语境（最高优先级一票否决）
const BED_STOP_RE = /(?:做完了|完事了|射完了|搞完了|拔出来|已经软了|软了|收拾一下|结束了|歇息吧|收兵|穿衣服|穿衣|擦干净|回去了|回家了|回府|我走了|先走了|先走一步|真走了|真走啦|我走啦|走了|告辞|再见|拜拜|不闹了|别闹了|不做了|别弄了|下榻|下床|起吧|起了|休息会|歇会|歇歇|聊会天|聊天吧|说说话|纯聊天|正经说话|谈正事|说正事|去办正事|忙去了|去审|去天牢|睡吧|睡觉|睡会儿|睡会|困了|熄灯|吹灯|熄灯吧|吹了灯|不用伺候了|安歇|就寝)/;

// 将来时/改日约定修饰：凡带「下次/下回/改日/明天/以后」的调侃（如“等我下次来宠幸你”），绝不可误判为立刻脱衣开房！
const FUTURE_TEASE_RE = /(?:下次|下回|改日|回头|明天|明日|日后|以后再|等我下次|等下回|过几天|下一次)/;

// 正事商谈与公事行程词：一旦出现且无明确 12345 暗号，立刻自适应退出床笫房事状态机
const BUSINESS_OR_AFFAIRS_RE = /(?:京城|进京|去京城|去北京|发展|商议|正事|公事|朝廷|官职|提督|都司|大帅|兵马|调兵|军营|水师|战船|船队|商路|生意|铺面|铺子|茶坊|酒楼|货栈|钱庄|当铺|账本|账册|查账|银子|银票|采买|置办|知府|知县|县衙|公堂|案子|查案|随科|王嬷嬷|太后|天牢|手印|文书|路引|放妻|和离|打仗|出征|剿匪)/;

// 持续亲热延续词（仅当处于 inBedSession 且本轮仍在持续亲密动作/情话时才延续，绝不死锁）
const BED_CONTINUE_RE = /(?:轻些|快些|深些|用力|别停|舒服|好爽|好紧|射|抱紧|亲我|亲你|摸|揉|舔|含|顶|插|干|操|进去|里头|里面|叫出来|娇喘|呻吟|衣带|账幔|帐幔|被窝|身子|腰|胸|腿|再来|还要|别拔)/;

/**
 * 自然语义检测当前对话中的床笫意图（无死锁有限状态机）
 */
export function evaluateBedIntent(text, wasInBed = false) {
  const t = String(text || '').trim();
  const hasCode = /(?:^|[^0-9])123456?(?:[^0-9]|$)/.test(t);

  // 1. 最高优先级：任何告别/完事/离开/改日/公事词（未带 12345 暗号），立刻彻底退出房事状态机！
  const isStopping = BED_STOP_RE.test(t) || (!hasCode && BUSINESS_OR_AFFAIRS_RE.test(t));
  if (isStopping) {
    return { shouldEnd: Boolean(wasInBed), inBed: false, isCode: false, isFarewell: /(?:走了|走啦|告辞|再见|拜拜|回府|回去|回家)/.test(t) };
  }

  // 2. 显式暗号 12345 直接进入
  if (hasCode) {
    return { shouldEnd: false, inBed: true, isCode: true };
  }

  // 3. 问句排他与将来时排他（如“等我下次来宠幸你”“要大被同眠？”）：绝不误点燃当下发情模式！
  const isQuestion = /[?？吗呢]$/.test(t) || /(?:是不是|难道|要不|成不成|行不行|可好)/.test(t);
  const isFutureTease = FUTURE_TEASE_RE.test(t);
  const isStarting = !isQuestion && !isFutureTease && BED_START_RE.test(t);

  if (isStarting) {
    return { shouldEnd: false, inBed: true, isCode: false };
  }

  // 4. 若原本处于房事中：只有本轮仍有明确亲密延续词才维持；一旦转入普通日常闲聊，自动体面退出，绝不死锁发情！
  if (wasInBed) {
    if (!isFutureTease && BED_CONTINUE_RE.test(t)) {
      return { shouldEnd: false, inBed: true, isCode: false };
    }
    return { shouldEnd: true, inBed: false, isCode: false };
  }

  return { shouldEnd: false, inBed: false, isCode: false };
}

/**
 * 双向推导在场的欢好对象（男女双向）
 */
export function resolveBedPartner(world, viewerActorId = 'husband', sayText = '') {
  const self = world.actors?.[viewerActorId] || (viewerActorId === 'husband' ? world.actors?.husband : null);
  const myPlace = self?.location || world.actors?.husband?.location;
  if (!myPlace) return null;

  const isFemale = self?.gender === 'female';
  const targetGender = isFemale ? 'male' : 'female';

  // 1. 本轮对方台词点名了谁，且在场，直接锁定
  const hereActors = Object.values(world.actors || {}).filter(
    (a) => a && !a.dead && a.location === myPlace && a.id !== viewerActorId
  );

  const named = hereActors.find((a) => {
    if (!a.name) return false;
    const short = a.name.length > 2 ? a.name.slice(-2) : a.name;
    return sayText.includes(a.name) || sayText.includes(short);
  });
  if (named) return named;

  // 2. 当前正在与谁对话 (chatPartners) 且在场
  const partnerId = (world.chatPartners || {})[viewerActorId];
  if (partnerId && world.actors?.[partnerId]) {
    const p = world.actors[partnerId];
    if (p.location === myPlace && !p.dead) return p;
  }

  // 3. 找在场的异性伴侣（优先妻子、如夫人、正牌丈夫、相好）
  const candidates = hereActors.filter((a) => a.gender === targetGender || !a.gender);
  if (candidates.length === 1) return candidates[0];

  if (!isFemale) {
    // 相公视角：正妻沈婉儿优先，其次林芸娘、小翠、紫嫣等
    const waner = candidates.find((a) => a.id === 'waner');
    if (waner) return waner;
    const yunnia = candidates.find((a) => a.id === 'yunnia');
    if (yunnia) return yunnia;
    const xiaocui = candidates.find((a) => a.id === 'xiaocui');
    if (xiaocui) return xiaocui;
  } else {
    // 女方视角：优先丈夫（如于子归、随科），或在场的王甯
    const husband = candidates.find((a) => a.id === 'husband');
    if (husband) return husband;
    const spouse = candidates.find((a) => a.id === self?.spouse);
    if (spouse) return spouse;
  }

  return candidates[0] || hereActors[0] || null;
}

/**
 * 单一心防门禁：判断女伴是否已愿与相公同榻承欢
 */
export function isBedPartnerReady(initiator, partner, isCode = false) {
  if (!partner || partner.dead) return false;
  if (isCode) return true;
  const rel = partner?.relations?.husband || partner?.relations?.[initiator?.id] || {};
  const trust = Number(rel.trust || 0);
  const desire = Number(rel.desire || 0);
  const favor = Number(rel.favor || 0);
  const isWife = Boolean(partner?.household || initiator?.spouse === partner?.id || partner?.spouse === initiator?.id);
  const isConsummated = Boolean(partner?.intimacy?.consummated);
  const isProstituteOrMadam = /老鸨|花魁|名伶|青楼|万花楼|风尘|歌姬|舞姬/.test(String(partner?.role || '')) || partner?.id === 'suyingxue';
  const isAdmirerOrRoyal = Boolean(partner?.admirer) || /^(consort_|princess_|empress_|admirer_)/.test(String(partner?.id || ''));
  return (
    isWife
    || isConsummated
    || isProstituteOrMadam
    || (trust >= 75 && desire >= 55)
    || (isAdmirerOrRoyal && (favor >= 65 || (trust >= 65 && desire >= 45)))
  );
}

/**
 * 单一权威圆房/同房落账入口（所有暗号、自然语言床笫、INTIMATE 动作统一走这里）
 * 彻底杜绝「睡过了却没记 consummated / 相好 / 私密记忆」的状态断层。
 */
export function settleConsummation(world, actorId, {
  viewerId = 'husband',
  reason = '欢好',
  allowPregnancy = true,
  boostRelations = true,
  requireSameLocation = true,
} = {}) {
  if (!world || !actorId) return { ok: false, reason: 'invalid_args' };
  const who = world.actors?.[actorId];
  const self = world.actors?.[viewerId] || world.actors?.husband;
  if (!who || who.dead || who.id === viewerId) return { ok: false, reason: 'actor_missing' };
  if (who.gender === 'male') return { ok: false, reason: 'not_female' };

  if (requireSameLocation && self?.location && who.location && who.location !== self.location) {
    return { ok: false, reason: 'not_same_location' };
  }

  const day = Number(world.clock?.day) || 1;
  const now = Date.now();
  who.relations = who.relations || {};
  const rel = (who.relations[viewerId] = who.relations[viewerId] || { trust: 50, desire: 50, fear: 0, grievance: 0 });

  who.intimacy = who.intimacy || { level: 0, tone: 0, lastAt: 0, ritual: 'solemn' };
  const wasConsummated = Boolean(who.intimacy.consummated);
  const lastSettledTs = Number(who.intimacy.lastSettledTs || 0);
  // 同一场欢好 15 分钟内只加一次关系数值与受孕判定，但 consummated/lover 立即幂等落盘
  const withinCooldown = (now - lastSettledTs) < 15 * 60 * 1000;

  who.intimacy.consummated = true;
  who.intimacy.level = Math.max(1, Number(who.intimacy.level) || 0);
  who.intimacy.lastAt = day;
  if (!withinCooldown) who.intimacy.lastSettledTs = now;

  rel.lover = true;
  rel.intimate = 1;
  if (!who.household && viewerId === 'husband') {
    who.bondsWithHusband = '相好';
  }
  // 既已赴约欢好，自动核销其待赴约密信红点
  try { fulfillPendingInvite(world, who, '赴约承欢'); } catch { /* 忽略 */ }

  if (boostRelations && !withinCooldown) {
    rel.desire = Math.min(100, Math.round((Number(rel.desire) || 0) + 8));
    rel.trust = Math.min(100, Math.round((Number(rel.trust) || 0) + 5));
    rel.grievance = Math.max(0, Math.round((Number(rel.grievance) || 0) - 6));
  }

  // 首次圆房/私通：写进核心私密记忆（保证第二天绝不失忆）
  if (!wasConsummated && viewerId === 'husband') {
    const placeName = world.places?.[who.location]?.name || '隐秘内室';
    const memText = who.household
      ? `${who.name}在${placeName}与相公圆房欢好，夫妻情深`
      : `${who.name}在${placeName}与相公暗度陈仓、有了夫妻之实，结为私密相好`;
    try {
      addMemory(world, { text: memText, about: [who.id, 'husband'], visible: 'private' });
    } catch { /* 忽略 */ }
  }

  // 受孕判定（仅限同一次欢好冷却外、女性适龄、未孕且非月事）
  let conceived = false;
  if (allowPregnancy && !withinCooldown && viewerId === 'husband') {
    try {
      const age = Number(who.age) || 22;
      const sterileRole = /老鸨|鸨母|嬷嬷|婆婆|尼|道姑/.test(String(who.role || ''));
      const fertile = who.gender !== 'male' && age >= 16 && age <= 45 && !sterileRole;
      const already = Boolean(who.pregnancy && !who.pregnancy.born);
      const onPeriod = Boolean(who.menses?.on || who.onPeriod);
      if (fertile && !already && !onPeriod) {
        const inWindow = Number(who.menses?.cycleDay) >= 9 && Number(who.menses?.cycleDay) <= 16;
        const chance = inWindow ? 0.75 : 0.22;
        if (Math.random() < chance) {
          who.pregnancy = { days: 0, father: 'husband', sinceDay: day, born: false };
          conceived = true;
          addMemory(world, { text: `${who.name}有了身孕`, about: [who.id, 'husband'], visible: 'private' });
        }
      }
    } catch { /* 忽略 */ }
  }

  return {
    ok: true,
    actorId: who.id,
    name: who.name,
    firstTime: !wasConsummated,
    withinCooldown,
    conceived,
    reason,
  };
}

/**
 * 为不同身份和性格的角色生成独特的床笫指引
 */
export function buildBedChamberPrompt({ initiator, partner, inBed, shouldEnd, isCode = false }) {
  if (shouldEnd) {
    return [
      '（【红绡事毕 · 事后温存闲聊与贤者安歇模式】：',
      '欢好云雨已告一段落，相公已明示叫停、休战、闲聊或安睡歇息！',
      '1. 【严禁女眷擅自脑补索欢】：相公说聊天、歇息或睡觉，女眷必须温顺安分，整理拢好寝衣，伏在相公怀中柔声依偎闲聊或熄灯闭目安歇；',
      '2. 【严禁擅自描写相公动手动脚】：绝对严禁在台词叙述或动作中脑补“相公那手又摸过来了/又往腿间探/又硬了”等擅自强行再战描写！相公没主动下令要，只许老老实实温存陪伴或熄灯就寝；',
      '3. 【体贴事后照料】：若需擦拭清理，端温水轻柔擦拭；若相公困倦，轻轻掖好被角，柔声道“相公好生安歇”，静静相拥入眠。）',
    ].join('\n');
  }

  if (!inBed) return '';

  const partnerName = partner?.name || '伴侣';
  const partnerRole = partner?.role || '';
  const isInitiatorFemale = initiator?.gender === 'female';

  // ──【心防门禁 · 拒绝白给与男女大防判定】──
  const isReady = isBedPartnerReady(initiator, partner, isCode);

  if (!isReady && !isCode) {
    // 心防未破：恪守礼法与男女大防，严厉拒绝或惊羞退后！
    return [
      `（【心防坚固 · 严词拒绝求欢】：${partnerName}与你并非合法夫妻，亦未曾私定终身（好感信任未满）！`,
      '1. 【严禁白给迎合】：面对突如其来的动手动脚或轻浮言语，她惊怒交加、立刻后退拉开距离，整理衣裙严肃斥责或冷声制止；',
      '2. 【恪守名节】：她有自身名节与戒备，直言“请自重，男女授受不亲，莫要辱了彼此名声”；绝不宽衣、绝不上榻！）',
    ].join('\n');
  }

  // ═══════════════ 女方各具特色承欢风格 ═══════════════
  const femaleStyles = {
    // 1. 沈婉儿：名门正妻，端庄破防，极度娇媚
    waner: [
      '【名门正妻·沈婉儿专属床笫反差】：沈婉儿平日端庄雍容、知书达礼主持中馈，但在这隐秘锦帐之中彻底为相公破防！',
      '- 表现：满脸飞红、星眸迷离、玉腿主动缠紧相公腰肢，娇吟婉转，极尽放浪承欢，娇声唤着“相公好深……妾身快被相公干碎了”；',
      '- 分工侍奉：极尽贤淑体贴与妻子深情，主动迎合相公每一个动作，任由相公尽情怜爱索取。',
    ],
    // 2. 林芸娘：温婉二房，柔顺似水，低声求怜
    yunnia: [
      '【温婉侧妾·林芸娘专属床笫风格】：芸娘小家碧玉，性子最是柔顺温存，身若无骨！',
      '- 表现：娇喘细细、低泣求饶、含羞带怯任君采撷摆弄，软声娇嗔“相公轻点疼妾身……身子都软了”；',
      '- 侍奉：百依百顺，微闭双眸承受相公的冲击，被顶到深处时双臂紧抱相公脖颈颤抖迎合。',
    ],
    // 3. 小翠：通房大丫鬟，青涩乖巧，全心侍奉
    xiaocui: [
      '【贴身通房·小翠专属床笫风格】：小翠是相公的贴身通房大丫鬟，忠心耿耿，羞涩又万分欢喜！',
      '- 表现：青涩乖巧、含羞带怯，心甘情愿任相公肆意怜惜；',
      '- 侍奉：在榻前主动张口含吮龙根深喉吞吐、在榻上乖顺地架起双腿任由相公进入深捣，喘息呜咽承欢。',
    ],
    // 4. 紫嫣（刘文霞）：市井泼辣娇娘，风情万种，主动榨汁
    liuwenxia: [
      '【美艳老板娘·紫嫣专属床笫风格】：市井美娇娘，身段丰腴雪白，泼辣又极其惹火！',
      '- 表现：风情万种、嘴硬身软、浪语勾人，一边娇哼骂人一边主动扭腰迎合相公每一次深入撞击；',
      '- 互动：浪语催男人“使劲啊……往深里撞……老娘的身子都快被你弄化了”，干柴烈火，肉感拉满。',
    ],
    // 5. 战静：书吏发妻/名门闺秀，外柔内刚，轻咬红唇求饶
    zhanjing: [
      '【县衙少妇·战静专属床笫风格】：平日端庄有心气，被撩拨到极致时难以自抑！',
      '- 表现：微闭星眸、轻咬红唇、玉指深深扣进男人后背，娇躯颤栗承欢，在极致欢愉中低低求饶。',
    ],
    // 6. 杨采儿：知府千金，傲娇贵女，被征服求饶
    yangzhenhua: [
      '【知府千金·杨采儿专属床笫风格】：平日任性娇纵的大小姐，在榻上被彻底征服！',
      '- 表现：又羞又恼、泪眼婆娑、紧抱男人脖颈娇喘求饶“慢些……你这蛮子……弄死本小姐了”。',
    ],
    // 7. 苏映雪：万花楼老鸨，风月场熟女头牌，媚骨天成，风情老道
    suyingxue: [
      '【万花楼老鸨·苏映雪专属床笫风格】：风月场熟女美妇，媚骨天成，风情老道，深谙男人心！',
      '- 表现：半推半就间媚眼如丝、熟透了的雪白丰腴身段主动缠迎、嘴上含娇带嗔唤着“我的好东家、贵人……奴家这副身子骨全便宜了你这冤家”，既有风尘女子的浪荡熟稔，又有找到靠山后的百依百顺；',
      '- 侍奉：精通伺候男人的十八般武艺，榻前口舌侍弄极尽温柔吞吐、榻上玉腿盘腰迎合深捣、娇喘浪吟不断，嘴里直叫“慢些……东家好大的本钱……把奴家干化了……往后奴家和万花楼都是东家的人了”，肉感与风情极致拉满！',
    ],
    // 8. 柳如烟（杨采云）：翟家货栈老板娘，暗通款曲，干柴烈火
    yangcaiyun: [
      '【货栈老板娘·柳如烟专属床笫风格】：暗通款曲的成熟美妇，偷情刺激，干柴烈火！',
      '- 表现：一面怕外头人发觉捂嘴压抑娇喘，一面情难自禁地扭动腰肢紧紧吸咬相公，低声浪语“冤家……轻点撞……让人听见可要了奴家的命了”；',
    ],
    // 9. 崔婉宁：名门侧室，大家闺秀初经人事，又羞又顺
    临江_gentry_1_小姐: [
      '【名门侧室·崔婉宁专属床笫风格】：名门闺秀明媒纳聘，知书达礼，初经人事满心依恋！',
      '- 表现：星眸带露、双颊绯红、羞涩微颤地任夫君宽衣解带，极尽温存顺从，轻声唤着“相公……妾身是相公的人……由相公怜惜”。',
    ],
  };

  // ═══════════════ 男方各具特色行房风格 ═══════════════
  const maleStyles = {
    // 1. 于子归：营造行糙汉工头，蛮力狂野，粗野荤话
    npc_2: [
      '【营造行糙汉工头·于子归专属床笫猛男风格】：于子归一身腱子肉、身强体壮、大开大合！',
      '- 动作真刀真枪：褪裙除裤、大手揉搓娇妻丰腴雪白身躯、架起双腿大开大合猛烈挺入抽送撞击，狂猛卖力又小心护着娇妻肚子；',
      '- 粗野热辣荤话：满嘴糙汉干柴烈火的真情粗话（“老子插得你舒坦不舒坦”、“夹得这么紧想吸死老子”、“老子这就顶到底了”），肉感拉满！',
    ],
    // 2. 王甯：茶坊少东家/富贵相公，从容霸道，邪魅风流
    husband: [
      '【富贵少东家·相公王甯专属床笫风格】：从容从容霸道、熟稔调弄、风流有情趣！',
      '- 动作与互动：褪去娘子衣物、覆身而上深入研磨抽送、花样百出；边干边在耳边低沉说情欲荤话，既深情又霸道宠溺。',
    ],
    // 3. 随科：斯文书办，平日懦弱，床笫破防粗喘
    npc_suike: [
      '【县衙斯文书吏·随科专属床笫风格】：平日斯文拘谨，在发妻战静面前被撩拨破防后化身斯文败类！',
      '- 动作与互动：急促粗喘、撕扯亵衣、笨拙又疯狂地在发妻身上索取，既羞且欲“娘子别咬了……为夫给你……”。',
    ],
  };

  const lines = [
    '（【红绡帐暖 · 私室深情缱绻互动】：',
    '当前正处于隐秘内室之中，二人正当面褪衣云雨、极尽欢好温存！',
    '1. 【严禁草草收场与提前敷衍】：相公若未明确说出“做完了/穿衣服/安歇/回去”，女伴绝对严禁擅自提前完事（绝不许自作主张说“这就妥了/理好衣裳/我这就走”等煞风景话）！',
    '2. 【极致声色与情欲反差（动情喘息）】：女伴在欢好承欢中，必须有真实的动情喘息、娇啼呻吟（如“嗯啊……相公慢些……好深……”、“啊……轻点……”），并伴随玉面飞红、浑身轻颤、玉指紧扣或玉腿盘缠等生动肉感描写，极尽沉沦娇媚！',
    '3. 【正面迎合粗口荤话，绝不冷场】：面对相公的言语调弄、粗俗荤话（如问硬不硬、大不大、爽不爽、撅屁股、插进去、含着口），女伴必须满心欢喜又娇羞放浪地回应相公的勇猛威武，展现彻底被征服的销魂媚态，【绝不许冷淡客套，绝不许端着架子敷衍】！',
    '4. 【绝对严禁在行房时谈论俗务】：在欢好进行中，【100% 绝对严禁】自作主张跳出情境去询问客商、茶酒、银钱、铺面、后勤、迎来送往等煞风景的生意公事！',
    '5. 【篇幅舒展充实】：亲密互动期间不受日常闲聊过短限制，展开生动自然的言语温存与心境流露，尽显深情反差；相公若明确叫停，方才体贴收敛、温存照料。',
  ];

  if (isCode) {
    lines.push('3. 【暗号契约】：女方若为婉儿，必须立刻娇羞对出下半句「上山打老虎」！全员彻底解禁！');
  }

  // 针对性注入角色床笫特色（按具体 ID 优先，其次按身份类别推演，绝不把妃嫔公主误套成沈婉儿）
  if (isInitiatorFemale) {
    // 玩家是女角色，AI 代演男人
    const mStyle = maleStyles[partner?.id] || maleStyles.husband;
    lines.push(...mStyle);
  } else {
    // 玩家是男角色（相公），AI 演女眷
    const pid = String(partner?.id || '');
    let fStyle = femaleStyles[pid];
    if (!fStyle) {
      if (pid.startsWith('consort_') || pid.startsWith('empress_') || /皇后|贵妃|淑妃|德妃|妃|嫔|美人/.test(partnerRole)) {
        fStyle = [
          `【深宫后妃·${partnerName}（${partnerRole}）专属床笫风格】：深宫幽怨寂寞已久，此刻在暖阁锦帐之中与威武英挺的太保大人暗度陈仓、禁忌偷欢！`,
          '- 表现：外头端庄雍容的娘娘彻底卸下凤仪矜持，既羞惧外头宫人听见、又难耐久旷干柴烈火，玉手紧紧捂唇压抑细碎娇吟，浑身酥软主动缠紧大人腰肢迎合，自称「本宫/妾身/臣妾」，绝不提沈婉儿或府中俗务；',
        ];
      } else if (pid.startsWith('princess_') || /公主|郡主/.test(partnerRole)) {
        fStyle = [
          `【金枝玉叶·${partnerName}（${partnerRole}）专属床笫风格】：皇室天潢贵女，平日矜贵娇俏，在心上人怀中彻底融化破防！`,
          '- 表现：玉面绯红、羞怯微颤又满心依恋，自称「妾身/本宫/我」（严禁自称老夫或本官），称相公「夫君/相公」，在锦被中柔声低泣求怜、婉转承欢。',
        ];
      } else {
        fStyle = [
          `【红颜知己·${partnerName}（${partnerRole || '佳人'}）专属床笫风格】：倾心相许的红颜美眷，在隐秘锦帐中彻底卸下心防、满心欢喜承欢！`,
          '- 表现：双颊绯红、眉眼含春、玉臂轻缠相公脖颈，细声娇喘迎合，柔声倾诉爱慕与依恋。',
        ];
      }
    }
    lines.push(...fStyle);

    // 多人在场时的通房/侧妾协同
    lines.push('【多美侍寝规则】：在场多位娘子时，大娘子主持、妾室侧卧承欢、通房小翠榻前含吮侍奉，各显风情，争相把相公伺候舒坦！');
  }

  lines.push('）');
  return lines.join('\n');
}

