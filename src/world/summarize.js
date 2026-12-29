/**
 * 状态摘要 —— 把世界状态压成一段给叙述层看的「天机」文字
 * 纯规则生成，不调用大模型；目标 ≤ 800 token。
 */
import { loadState, worldDate, placeFacts, readRecentEvents, seasonCN, shichenOf, round2, ensureCities, standingOf, forceOf } from './state.js';
import { arcViewFor } from './arcs.js';
import { describeScene } from './scene.js';
import { recentActivities } from './actors.js';
import { recallMemories } from './memory.js';
import { getHusbandOfficialInfo, ensureOfficialCredentials } from './items.js';
import { isSameLocation } from './position.js';
import { formatPregnancy, pregnancyStageInfo, isRoyalConsortMother, isSecretOuterMother } from './pregnancy.js';
import { isInvitePending } from './admirer.js';

function money(assets) {
  const parts = [];
  parts.push(`现银 ${round2(assets.silver)} 两`);
  if (Number(assets.copper)) parts.push(`铜钱 ${assets.copper} 吊`);
  const income = (assets.properties || []).reduce((s, p) => s + (Number(p.incomePerDay) || 0), 0);
  if (income > 0) parts.push(`日入 ${round2(income)} 两`);
  return parts.join(' · ');
}

function propsDetail(props) {
  const bits = [];
  for (const p of props) {
    const extra = [];
    if (p.staff) extra.push(`${p.staff}个人手`);
    const s = `${p.name}（日入${p.incomePerDay}两${extra.length ? '，' + extra.join('，') : ''}）`;
    bits.push(s);
  }
  return bits.join('；');
}

function propsLine(assets) {
  const props = (assets.properties || []).filter((p) => p.status !== '正常营业');
  if (props.length === 0) return '';
  return props.map((p) => `${p.name}（${p.status}）`).join('、');
}

// 只列「主子级」在场者。仆役（阿吉/小翠）一律不列：
// 一旦把仆人写进【在场】，模型遇到"回家/看茶"这类场景就会让仆人抢答，把主母的戏抢走。
// 只把「仆人」排除在【在场】之外（他们抢话），其余在场的人一律给出态度，好人坏人都有阻力
const SERVANT_IDS = new Set(['xiaocui', 'aji']);

/**
 * 把关系数值翻译成「她此刻的态度」。
 * 只给阻力（好不好接近、会不会答应），**不给结局**——成不成由天道演。
 */
function attitudeOf(actor) {
  const d = Number(actor?.relations?.husband?.desire ?? 0);
  const t = Number(actor?.relations?.husband?.trust ?? 0);
  const g = Number(actor?.relations?.husband?.grievance ?? 0);

  // 府里的下人：听差遣的自家人，不谈交情也不谈男女
  if (actor?.servant) {
    if (g >= 60) return '心里有气，但不敢违拗';
    if (t >= 60) return actor.gender === 'male' ? '忠心办事的伙计，最得力' : '贴心的丫头，最得力';
    return actor.gender === 'male' ? '府里的伙计，听你差遣' : '府里的丫头，听你差遣';
  }

  // 府里的男仆/伙计：听差遣的下人，不谈交情也不谈敌意
  if (actor?.gender === 'male' && actor?.household) {
    if (g >= 60) return '心里有气，但不敢违拗';
    if (t >= 60) return '忠心办事的伙计，最得力';
    return '府里的伙计，听你差遣';
  }

  // 外头的男人：谈的是交情与敌意，不是欲望
  if (actor?.gender === 'male') {
    if (g >= 60) return '对你有敌意，见面就要生事';
    if (g >= 30) return '心里有疙瘩，面上还得应酬';
    if (t >= 60) return '跟你称兄道弟，未必真心';
    return '点头之交，各怀算盘';
  }

  // 已进门的妻妾侍女：是自己人，绝不会真拒绝，最多闹闹小脾气
  if (actor?.household) {
    if (g >= 60) return '心里有气，会闹一场、要哄，但仍是你的妻妾';
    if (d >= 60) return '心里有你，主动迎合';
    if (d >= 30) return '愿意服侍，但会撒撒娇、拿你两句';
    return '虽有些倦，仍会应下';
  }

  // 外人 / 有夫之妇：这里才是真阻力
  if (g >= 60) return '心里有怨，轻易不松口';
  // 已经成过事的相好：嘴上还要端着，身子早应了——不会再"到此为止"
  if (actor?.intimacy?.consummated) {
    if (d >= 50) return '已是你的相好，嘴上推拒两句，身子早应了';
    return '心里早已应了，只是没到那一步';
  }
  if (d >= 70 && t >= 55) return '心里已有你，半推半就';
  if (d >= 45) return '有点意动，但要给足由头与体面';
  if (t >= 45) return '当你是可信的人，但到此为止';
  if (d <= 20 && t <= 30) return '只是相识，提防着——第一次必拒，硬来会翻脸';
  return '有意无意地打量着，不肯先开口';
}

function relationLine(actor) {
  const r = actor?.relations?.husband;
  if (!r) return actor?.name || '';
  const bits = [`信任${Math.round(r.trust ?? 0)}`, `欲望${Math.round(r.desire ?? 0)}`];
  if (Number(r.grievance) > 0) bits.push(`怨怼${Math.round(r.grievance)}`);
  return `${actor.name}（${bits.join(' ')}｜${attitudeOf(actor)}）`;
}

function describeEvent(e) {
  if (!e) return '';
  const day = `第${e.day}日`;
  if (e.action === 'gossip') return `${day}·市井风闻：${e.payload?.text || ''}`;
  if (e.action === 'event_fired') return `${day}·${e.payload?.desc || '城中起了变故'}`;
  if (e.action === 'settle') return '';
  if (e.payload?.text) return `${day}·${e.payload.text}`;
  return '';
}

/**
 * 生成给相公端（丈夫）看的状态摘要。
 * 女主人端与孩子端不出这段，避免王家账本串味（见 docs/world-engine.md 第 13 节）。
 */
export function buildStateSummary(dataDir, { roleName = '', memberKey = 'husband', viewer = null } = {}) {
  try {
    const world = loadState(dataDir);
    try { ensureOfficialCredentials(world); } catch { /* 忽略 */ }
    const offInfo = getHusbandOfficialInfo(world);
    const lines = [];

    // ── 真人扮演某个世界里的人物：只给她自己该知道的视角 ──
    if (viewer && viewer !== 'husband' && world.actors?.[viewer]) {
      const meV = world.actors[viewer];
      const dayV = world.clock?.day ?? 1;
      const hourV = world.clock?.hour ?? 0;
      const wdV = worldDate(world);
      const placeV = world.places?.[meV.location]?.name || meV.location || '';
      lines.push(
        `【天机】${world.era || '乾宁三年'}·${seasonCN(world.clock?.season || 'spring')} ${wdV ? `${wdV.month}月${wdV.day}日` : `第${dayV}日`}${wdV?.lunar ? `（农历${wdV.lunar.text}）` : ''} ${shichenOf(hourV)}`,
      );
      lines.push(`【你是谁】${meV.name}，${meV.role || ''}。${(meV.goals || []).length ? `你心里惦记的事：${meV.goals.join('、')}。` : ''}`);
      lines.push(`【所在】${placeV}`);
      // 同处的人（不透露别人对你的好感数值，只给人名与身份）
      const othersV = Object.values(world.actors || {}).filter(
        (a) => a && a.id !== viewer && a.id !== 'husband' && a.kind !== 'human' && isSameLocation(a.location, meV.location),
      );
      const husbandHere = isSameLocation(world.actors?.husband?.location, meV.location);
      const spouseV = Object.values(world.actors || {}).find(
        (x) => x && x.id !== viewer && x.id !== 'husband' && x.gender === 'male' && x.home && meV.home && x.home === meV.home,
      );
      const husTitleV = offInfo.hasOffice ? `${offInfo.rank}·${offInfo.highestTitle}、临江王家大东家` : '临江茶坊少掌柜';
      const presentNames = [
        ...(husbandHere ? [`王甯（${husTitleV}，与她相好）`] : []),
        ...othersV.map((a) => {
          const isSpouse = spouseV && a.id === spouseV.id;
          return `${a.name}（${a.role || ''}${isSpouse ? '·她的丈夫' : ''}）`;
        }),
      ];
      lines.push(`【在场】${presentNames.length ? presentNames.join('、') : '只你一人'}`);
      // 你自己的心事（以你的感受表述，不给数字）
      const relV = meV.relations?.husband;
      if (relV) {
        const feel = [];
        if (Number(relV.grievance) >= 40) feel.push('心里有气还没消');
        else if (Number(relV.grievance) >= 15) feel.push('心里有点疙瘩');
        if (Number(relV.desire) >= 60) feel.push('对他有情意');
        else if (Number(relV.desire) >= 35) feel.push('对他有些意动');
        if (Number(relV.trust) >= 60) feel.push('信得过他');
        else if (Number(relV.trust) < 35) feel.push('对他还留着心');
        lines.push(`【你此刻的心事】${feel.length ? feel.join('；') : '说不上来'}`);
      }
      if (meV.pregnancy) lines.push(`【身孕】你已有身孕约${Math.floor((Number(meV.pregnancy.days) || 0) / 30)}个月`);
      // 只有你自己的孩子
      const myKids = Object.values(world.actors || {}).filter(
        (k) => k?.bornDay && String(k.role || '').includes(meV.name),
      );
      if (myKids.length) lines.push(`【你的孩子】${myKids.map((k) => `${k.name}（${Math.max(0, dayV - Number(k.bornDay))}天）`).join('、')}`);
      // 只有你自己的约定
      const myAppts = (world.appointments || []).filter(
        (a) => a && (a.actorId === viewer || a.name === meV.name),
      );
      if (myAppts.length) {
        lines.push(`【你应下的事】${myAppts.map((a) => `第${a.day}日${a.hour}时 在${world.places?.[a.place]?.name || '老地方'}${a.text ? `（${a.text}）` : ''}`).join('；')}`);
      }
      // 只有与她有关的旧事（统一走 recallMemories，完整保留不截断）
      const myMem = recallMemories(world, [viewer], { limit: 15 });
      if (myMem.length) lines.push(`【你记得的旧事（铁证事实，绝不可忘）】${myMem.join('；')}`);
      // 她认得的人：至少有相公/东家这一层关系，别装作不认识
      try {
        const husDesc = offInfo.hasOffice
          ? `朝廷兵部实授「${offInfo.rank}·${offInfo.highestTitle}」（手握兵部正式告身敕牒与紫金虎符官印，满城官民皆知），兼临江茶坊与运河大酒楼大东家`
          : '临江茶坊少东家';
        const aliasList = offInfo.hasOffice
          ? (offInfo.highestTitle.includes('提督') ? '「王大帅」「大帅」「军门大人」「大东家」「相公」' : `「${offInfo.shortCall || '相公'}」「王大人」「大东家」`)
          : '「王掌柜」「少东家」「相公」';
        if (viewer === 'liuwenxia') {
          lines.push(`【你认得的人】你的正牌丈夫是「于子归」（营造行工头，你叫他相公/当家的/子归）；王甯是${husDesc}，是你的地下相好（私下往来，有人叫${aliasList}说的是他，但王甯绝不是你的正牌丈夫！）。`);
        } else {
          lines.push(`【你认得的人】王甯（相公，${husDesc}）——有人尊称${aliasList}，说的就是他。`);
        }
      } catch {
        /* 忽略 */
      }

      // 她此刻所在的这间铺子，东家是谁（别把别人的铺子当成自己的）
      try {
        const myLoc = world.actors?.[viewer]?.location;
        const locName = String(world.places?.[myLoc]?.name || '');
        if (locName) {
          const pf = placeFacts(world, myLoc);
          if (pf) lines.push(pf);
        }
      } catch {
        /* 忽略 */
      }

      // 她自己的兵（如果有）
      try {
        const myF = world.forces?.[viewer];
        if (myF) {
          const total = (Number(myF.guards) || 0) + (Number(myF.militia) || 0) + (Number(myF.army) || 0);
          if (total > 0) {
            lines.push(`【你的人马】护院${myF.guards || 0} 乡勇${myF.militia || 0} 兵马${myF.army || 0} · 训练${myF.quality || 0} 士气${myF.morale || 0} 粮草${myF.supplies || 0}日`);
          }
        }
        const mineCities = Object.entries(world.cities || {}).filter(([, c]) => c.owner === `actor_${viewer}`);
        if (mineCities.length) lines.push(`【你的城】${mineCities.map(([n]) => n).join('、')}`);
      } catch {
        /* 忽略 */
      }

      // 她自己的主线（难关），只有她自己看得见
      try {
        const arc = arcViewFor(world, viewer);
        if (arc) {
          const doneArc = world.arcs?.[viewer];
          if (doneArc?.done) {
            lines.push(`【你的难关】${arc.title}——已了结：${doneArc.outcome || ''}`);
          } else {
            let limit = '';
            if (doneArc?.atEdge) {
              const left = 3 - ((Number(world.clock?.day) || 1) - Math.max(Number(doneArc.atEdgeDay) || 0, Number(doneArc.lastActiveDay) || 0));
              limit = left > 0 ? `（再不动手，${left}天后就由不得你了）` : '（已在最后关头）';
            }
            lines.push(`【你的难关】${arc.title}——${arc.hook}。眼下：${arc.step}${limit}`);
          }
        }
      } catch {
        /* 忽略 */
      }
      lines.push('【提醒】你只知道你亲眼见过、亲耳听过的事。别人的银钱、产业、与他人私下的往来，你一概不知，也不许"忽然懂了"。');
      return lines.join('\n');
    }

    const day = world.clock?.day ?? 1;
    const hour = world.clock?.hour ?? 0;
    const season = world.clock?.season || 'spring';
    const weather = world.clock?.weather || '';
    const wd = worldDate(world);
    const lunarText = wd?.lunar?.text ? `农历${wd.lunar.text}` : '';
    const solarText = wd ? `${wd.month}月${wd.day}日` : `第${day}日`;
    lines.push(
      `【天机】${world.era || '乾宁三年'}·${seasonCN(season)} ${solarText}${lunarText ? `（${lunarText}）` : ''} ${shichenOf(hour)}${weather ? ` ${weather}` : ''}`,
    );

    const me = world.actors?.[memberKey] || world.actors?.husband;
    const here = me?.location || 'tea_house';
    const placeName = world.places?.[here]?.name || '临江茶坊';
    lines.push(`【所在】${placeName}`);

    // 同场与偶遇：有别的真人在同一处，这场话就是公开的，私密不得外露
    try {
      lines.push(`【场合】${describeScene(world, here, memberKey).line}`);
    } catch {
      /* 场景信息失败不影响摘要 */
    }

    // 府中到底有谁：合并「府中」与「明媒妻妾」为单一精简列表，避免重复刷两遍
    try {
      const household = Object.values(world.actors || {}).filter(
        (a) => a && a.kind !== 'human' && a.household,
      );
      const seenNames = new Set();
      const familyItems = [];
      for (const a of household) {
        const nm = a.name || a.id;
        seenNames.add(nm);
        const where = world.places?.[a.location]?.name || '';
        const roomId = [a.residence?.placeId, a.assignedRoom, a.quarters, a.home].find((pid) => pid && world.places?.[pid]);
        const roomFull = roomId ? String(world.places[roomId]?.name || '') : '';
        const roomShort = roomFull ? roomFull.split('·').slice(-1)[0] : '';
        const roleTag = nm.includes('芸娘') ? '二房侧室' : (a.role || '家眷');
        const roomHint = roomShort ? `，居${roomShort}` : '';
        const locHint = where && where !== roomFull ? `，此刻在${where}` : (where && !roomShort ? `，在${where}` : '');
        familyItems.push(`${nm}（${roleTag}${roomHint}${locHint}）`);
      }
      // 补齐婚姻账本中未在 household 里的明媒妻妾（如默认二房侧室林芸娘等）
      const mList = Array.isArray(world.marriages) ? world.marriages : [];
      for (const m of mList) {
        if (!m || !m.name || seenNames.has(m.name)) continue;
        seenNames.add(m.name);
        const roleTag = m.name.includes('芸娘') ? '二房侧室' : (m.rank || '侧室');
        familyItems.push(`${m.name}（${roleTag}）`);
      }
      if (!seenNames.has('林芸娘')) {
        familyItems.push('林芸娘（二房侧室）');
      }
      if (familyItems.length > 0) {
        lines.push(`【府中】家人名分早定：${familyItems.join('、')}`);
      }

      if (offInfo.hasOffice) {
        const troopsTotal = Number(world.factions?.wangjia?.troops) || Number(world.military?.army) || 250;
        lines.push(`【官身】${offInfo.rank}·${offInfo.highestTitle}（剿匪${offInfo.quelled}股，精兵${troopsTotal}人，敕牒金印虎符俱全）`);
      }
    } catch {
      /* 忽略 */
    }

    const presentActors = Object.values(world.actors || {})
      .filter((a) => a && a.id !== 'husband' && a.kind !== 'human' && isSameLocation(a.location, here) && !SERVANT_IDS.has(a.id));
    const present = presentActors.map(relationLine).filter(Boolean);
    if (present.length > 0) {
      lines.push(`【在场】${present.join('、')}`);
      // 若在场有皇室成员（天子/皇后/皇子/公主/妃嫔），动态注入大乾皇室宗亲真实谱系，严禁胡编空气公主或忘掉亲姐妹
      const hasRoyalPresent = presentActors.some(
        (a) => a && (a.royal || /^(emperor|empress_|prince_|princess_|consort_)/.test(String(a.id || '')) || /天子|皇帝|皇后|公主|亲王|皇子|贵妃|淑妃|德妃|妃|嫔/.test(String(a.role || ''))),
      );
      if (hasRoyalPresent) {
        const royals = Object.values(world.actors || {}).filter((a) => a && !a.dead);
        const emp = royals.find((a) => a.id === 'emperor');
        const empress = royals.find((a) => a.id === 'empress_shen');
        const brotherPrinces = royals
          .filter((a) => a.id === 'prince_jingxuan' || a.id === 'prince_jingmo')
          .map((a) => `${a.title || a.role || '亲王'}·${a.name}（${a.age || 21}岁·天子胞弟）`);
        const sonPrinces = royals
          .filter((a) => a.id === 'prince_chengze')
          .map((a) => `${a.title || a.role || '皇子'}·${a.name}（${a.age || 8}岁·天子亲儿）`);
        const princesses = royals
          .filter((a) => String(a.id || '').startsWith('princess_'))
          .map((a) => {
            const kin = a.id === 'princess_zhaoyang' ? '天子长姐，称天子皇弟/陛下' : '天子胞妹，称天子皇兄';
            const mar = a.spouse === 'husband' ? '已嫁王甯为平妻' : '待字闺中';
            return `${a.title || a.label || a.role || '公主'}·${a.name}（${a.age || 18}岁，${kin}，${mar}）`;
          });
        const parts = [];
        if (emp) parts.push(`当朝天子${emp.name}（${emp.age || 25}岁，先帝嫡子）`);
        if (empress) parts.push(`中宫皇后${empress.name}（${empress.age || 23}岁）`);
        if (brotherPrinces.length) parts.push(`天子胞弟：${brotherPrinces.join('、')}`);
        if (sonPrinces.length) parts.push(`天子幼子：${sonPrinces.join('、')}`);
        if (princesses.length) parts.push(`天子同辈皇姐皇妹（【最高辈分铁律】：以下四位公主均是天子萧景隆的亲姐姐/亲妹妹，绝非萧景隆的女儿！先帝已崩，四位公主严禁称萧景隆为「父皇」，须称「皇兄」或「皇弟/陛下」！）：${princesses.join('、')}`);
        if (parts.length) {
          lines.push(`【大乾皇室谱系（铁定事实，严禁乱辈分或编造不存在的公主）】${parts.join('；')}。`);
        }
      }
      // 天牢诏狱过堂审讯上下文注入：当相公身处天牢面对面审讯在押犯人时，注入罪名与已录供词，严禁像茶馆闲聊！
      if (here === 'capital_prison' || here === 'jail_male') {
        const prisonersHere = presentActors.filter((a) => a && a.jailed);
        if (prisonersHere.length > 0) {
          const pLines = prisonersHere.map((p) => {
            const ch = p.jailed?.charge || '待审重罪';
            const qCnt = Array.isArray(p.jailed?.confessionQuotes) ? p.jailed.confessionQuotes.length : 0;
            const prevQ = qCnt > 0 ? `（此前已录 ${qCnt} 份口供，心理防线已有裂口）` : '（初入诏狱，或心存侥幸狡辩，或惊恐战栗）';
            return `${p.name}（原${p.formerRole || p.role || '人犯'}，所押罪名：「${ch}」${prevQ}）`;
          });
          lines.push(`【天牢诏狱过堂审讯铁律】：相公（从一品太子太保·执掌尚方宝剑）正亲坐锦衣卫诏狱公案前面对面提审在押阶下囚：${pLines.join('；')}。犯人身披重枷跪于血砖，绝不可像平辈闲聊！须随相公的步步追问、威逼、亮证攻心展现出真实的惊恐、辩解、防线瓦解乃至供出幕后指使与赃银去向；犯人亲口所说招供话语将由旁侧诏狱书吏实时录成铁证供状！`);
        }
      }

      // 岳家亲族上下文注入：让岳父岳母清晰认出眼前正是自家爱女的夫君、一品太保女婿，杜绝装傻不认识！
      const inLawsHere = presentActors.filter(
        (a) => a && (a.inLawOf || world.bonds?.husband?.[a.id]?.type === '岳婿' || world.bonds?.husband?.[a.id]?.type === '岳母'),
      );
      if (inLawsHere.length > 0) {
        const ilLines = inLawsHere.map((a) => {
          const wife = a.inLawOf ? world.actors?.[a.inLawOf] : null;
          const wName = wife?.name || a.inLawWifeName || '爱女';
          const kin = a.inLawKind === 'mother' ? '岳母' : '岳父';
          const visitNote = a.visitedBySonInLaw === false
            ? '（此前女婿刚收其女、今次亲自登门敬茶递帖，长辈先略端架子后倍感体面欣慰，从此一心向着女婿）'
            : '（亲家自己人，与女婿一荣俱荣，处处向着王甯撑腰）';
          return `${a.name}（${a.role || ''}，乃${wName}之亲${kin === '岳父' ? '父' : '母'}，即相公之${kin}${visitNote}）`;
        });
        lines.push(`【岳家亲眷（铁定姻亲关系，绝不可装作不认识女婿）】${ilLines.join('；')}。`);
      }

      // 密信赴约上下文注入：若在场佳人刚给相公发过密信邀约来此处相会，直接把信中事由注入，杜绝进门失忆装傻或旁人抢答胡编
      const nowMs = Date.now();
      const invitersHere = presentActors.filter((a) => {
        if (!a) return false;
        if (isInvitePending(a, nowMs, 48 * 3600 * 1000) && (!a.pendingInvite.placeId || isSameLocation(a.pendingInvite.placeId, here))) {
          return true;
        }
        return false;
      });
      if (invitersHere.length > 0) {
        const invLines = invitersHere.map((a) => `${a.name}（刚发密信约相公来此私会，信中写明：「${String(a.pendingInvite.text || '').slice(0, 140)}」）`);
        lines.push(`【密信赴约实情（必须紧扣接话，严禁失忆装傻或无关旁人抢话胡编）】${invLines.join('；')}。此刻相公依约登门，必须由发信佳人亲自顺着信中事由柔声开口！`);
      }
      // 在场的人各有自己的店/家：她在这儿说的"下楼招呼客人"，不是指自己的铺子
      const away = presentActors
        .filter((a) => a.home && a.home !== here && world.places?.[a.home])
        .map((a) => `${a.name}的铺子/家在${world.places[a.home].name}`);
      if (away.length > 0) {
        lines.push(`【各自的去处】${away.join('；')} —— 她此刻在${placeName}，要说"回自己铺子"才算离开。`);
      }
    }

    // 子嗣：严分内外！明面仅列王府内宅子嗣；深宫/府外暗认亲嗣仅在母妃/亲母独处时以私密血脉提醒
    try {
      const allKids = Object.values(world.actors || {}).filter((a) => a?.bornDay && a.role && /所生|所出/.test(a.role));
      const publicKids = allKids.filter((k) => !k.secretFather && k.household);
      if (publicKids.length > 0) {
        lines.push(
          `【王府子嗣】${publicKids
            .map((k) => `${k.name}（${k.role}，${Math.max(0, world.clock.day - Number(k.bornDay))}天）`)
            .join('、')}`,
        );
      }
      const presentIds = new Set(
        Object.values(world.actors || {})
          .filter((a) => a && !a.dead && a.id !== 'husband' && isSameLocation(a.location, here))
          .map((a) => a.id),
      );
      const hasOutsider = presentIds.has('emperor') || presentIds.has('empress_dowager') || presentIds.has('waner');
      const secretKidsHere = allKids.filter((k) => k.secretFather === 'husband' && Array.isArray(k.parents) && presentIds.has(k.parents[0]));
      if (secretKidsHere.length > 0 && !hasOutsider) {
        lines.push(
          `【暗认亲嗣·绝密守口如瓶】${secretKidsHere
            .map((k) => `${k.name}（${k.role}，${k.secretLineageNote || '明面随皇姓/外姓，实为你亲生骨肉'}）`)
            .join('；')} —— 仅你与生母私下心知肚明，对外绝不可露半点风声！`,
        );
      }
    } catch {
      /* 忽略 */
    }

    // 身孕：严分内外！内宅妻妾照常展示；皇后/六宫妃嫔与府外私密人妻的身孕仅在当事人在场且无皇帝/太后/正妻在侧时私密注入，彻底杜绝穿帮！
    try {
      const allPregs = Object.values(world.actors || {}).filter((a) => a?.pregnancy && !a.pregnancy.born);
      const housePregs = allPregs.filter((a) => a.household);
      if (housePregs.length > 0) {
        lines.push(
          `【内宅身孕】${housePregs
            .map((a) => {
              const d = Number(a.pregnancy.days) || 1;
              const st = pregnancyStageInfo(d);
              return `${a.name}（${formatPregnancy(d)}，${st.summary}）`;
            })
            .join('；')}`,
        );
      }
      const presentIds2 = new Set(
        Object.values(world.actors || {})
          .filter((a) => a && !a.dead && a.id !== 'husband' && isSameLocation(a.location, here))
          .map((a) => a.id),
      );
      const hasRiskyWitness = presentIds2.has('emperor') || presentIds2.has('empress_dowager') || presentIds2.has('waner');
      const secretPregsHere = allPregs.filter(
        (a) => (isRoyalConsortMother(a) || isSecretOuterMother(a)) && presentIds2.has(a.id),
      );
      if (secretPregsHere.length > 0 && !hasRiskyWitness) {
        lines.push(
          `【隐秘身孕·绝密】${secretPregsHere
            .map((a) => {
              const d = Number(a.pregnancy.days) || 1;
              const st = pregnancyStageInfo(d);
              const cover = isRoyalConsortMother(a) ? '明面上算作天子龙嗣、对外严守秘密' : '明面上秘不示人、不惊动王府内宅';
              return `${a.name}（${formatPregnancy(d)}，${st.summary}，实怀相公骨肉；${cover}）`;
            })
            .join('；')} —— 唯相公与当事人二人私下知情暗认，绝不许向天子、太后、正妻及任何外人泄露半个字！`,
        );
      }
    } catch {
      /* 忽略 */
    }

    // 天下朝政：按场景按需注入（内宅寝房闲叙时不刷朝堂山河，省动态全价 token；议事厅/官衙/皇宫/京城/军营/大酒楼/外场全量注入）
    const isPrivateInnerRoom = /正房|暖阁|卧房|东厢|西厢|跨院|后院|花园|茶坊|闺房|上房/.test(placeName)
      && !/议事|军机|衙|公堂|殿|宫|营|校场|酒楼|码头/.test(placeName);
    const hasCrisis = Boolean(world.court?.mandate?.wrath || (world.court?.decisions || []).some((d) => d.kind === 'regicide'));
    if (!isPrivateInnerRoom || hasCrisis) {
      try {
        ensureCities(world);
        const mine = Object.entries(world.cities || {}).filter(([, c]) => c.owner === 'wangjia');
        const powers = Object.values(world.powers || {})
          .filter((p) => p && p.kind !== '商帮')
          .slice(0, 4)
          .map((p) => `${p.name}(${p.kind},兵${p.troops})`);
        if (powers.length) lines.push(`【天下】${powers.join('、')}`);
        try {
          const coreOffices = ['宰相', '户部尚书', '兵部尚书', '江南巡抚', '临江知府', '临江府', '天子'];
          const offs = Object.entries(world.court?.offices || {})
            .filter(([k, o]) => coreOffices.some((co) => (o.title || '').includes(co) || k.includes(co)))
            .slice(0, 6)
            .map(([k, o]) => {
              const holder = o.holder ? world.actors?.[o.holder]?.name : null;
              return `${o.title}${holder ? ':' + holder : '（空缺）'}`;
            });
          if (offs.length) lines.push(`【朝中】${offs.join('、')}`);
          const mnd = world.court?.mandate || {};
          if (mnd.quality) {
            lines.push(`【天意】${mnd.quality === 'benevolent_deceived' ? '当今天子并非昏君，只是被权臣蒙蔽' : '当今天子'}：${mnd.note || ''}${mnd.wrath ? '（天道已降罚，天下大乱）' : ''}`);
          }
          const dec = (world.court?.decisions || []).filter((d) => d.kind === 'regicide');
          if (dec.length) {
            lines.push('【待决】相公已动过弑君之念。天道示警：杀的是被蒙蔽的仁君，真凶在朝中。你要把这话说给他听，等他亲口定夺——他不改口才可动手。');
          }
          if (world.flags?.chosenName && mnd.wrath) {
            lines.push(`【天命】${world.flags.chosenName} 已应运而起，各地义军并立`);
          }
        } catch {
          /* 忽略 */
        }
        const own = Object.entries(world.cities || {}).filter(([, c]) => c.owner === 'wangjia').slice(0, 3);
        if (own.length) {
          lines.push(
            `【你的地方】${own
              .map(([n, c]) => `${n}（${(c.goods || []).join('/') || '无特别物产'}，物价${c.price}，税${c.tax}%，民心${c.unrest}）`)
              .join('；')}`,
          );
        }
        lines.push(`【名声】士绅口碑${world.reputation ?? 50} · 官府通缉${world.wanted ?? 0}`);
        try {
          const key = viewer || 'husband';
          const allies = (world.allies?.[key] || []).map((id) => world.actors?.[id]?.name).filter(Boolean);
          if (allies.length) lines.push(`【盟友】${allies.join('、')}（可合兵）`);
        } catch {
          /* 忽略 */
        }
        if (mine.length) {
          lines.push(`【你的城】${mine.map(([n]) => n).join('、')}`);
        }
        const mil = world.military || {};
        if ((Number(mil.guards) || 0) + (Number(mil.militia) || 0) + (Number(mil.army) || 0) > 0) {
          lines.push(`【兵马】护院${mil.guards || 0} 乡勇${mil.militia || 0} 兵马${mil.army || 0} · 训练${mil.quality || 0} 士气${mil.morale || 0} 粮草${mil.supplies || 0}日`);
        }
      } catch {
        /* 忽略 */
      }
    }

    const moneyText = money(world.assets || {});
    const propsText = propsLine(world.assets || {});
    lines.push(`【家底】${moneyText}${propsText ? ` · ${propsText}` : ''}`);

    const milestones = Array.isArray(world.milestones) ? world.milestones.slice(-2) : [];
    if (milestones.length > 0) {
      lines.push(`【既定事实】${milestones.map((m) => String(m).slice(0, 80)).join(' / ')}`);
    }

    // NPC 自己的日子：只给事实（谁在忙什么），怎么演由天道裁定
    try {
      const acts = recentActivities(world, 2);
      if (acts.length > 0) {
        lines.push(`【近况】${acts.map((a) => `${a.name}在忙：${String(a.goal).slice(0, 24)}`).join('；')}`);
      }
    } catch {
      /* 忽略 */
    }

    // 账本消毒：府里已有的人，绝不可能再被"迎娶/纳聘"——这类记录是历史误记，一律不显示
    const houseKeys = new Set(
      Object.values(world.actors || {})
        .filter((a) => a?.household && a.name)
        .flatMap((a) => [a.name, a.name.length > 2 ? a.name.slice(-2) : a.name]),
    );
    const isBogusMarriage = (t) => {
      const s = String(t || '');
      if (!/(迎娶|迎纳|纳妾|聘礼|八抬|入府|进门|开脸|娶)/.test(s)) return false;
      for (const n of houseKeys) if (s.includes(n)) return true;
      return false;
    };
    // 只取「已经发生」的：时钟回拨后，旧账里会有晚于当前时刻的记录，不能当成已经发生的事
    const nowH = (Number(world.clock?.day) || 1) * 24 + (Number(world.clock?.hour) || 0);
    const recent = readRecentEvents(dataDir, 16)
      .filter((e) => (Number(e?.day) || 0) * 24 + (Number(e?.hour) || 0) <= nowH)
      .map(describeEvent)
      .filter(Boolean)
      .filter((line) => !isBogusMarriage(line))
      .slice(-3);
    if (recent.length > 0) lines.push(`【她记得】${recent.join('；')}`);

    // 暗号与亲密状态（契约的当前档位，不是台词）
    const ritualId =
      roleName === '傲娇助手'
        ? 'waner'
        : Object.entries(world.actors || {}).find(([, a]) => a?.role === roleName)?.[0];
    const intimacy = ritualId ? world.actors?.[ritualId]?.intimacy : null;
    if (intimacy?.ritual) {
      lines.push(
        intimacy.ritual === 'unlocked'
          ? `【私密】已解禁 · 语气档位 ${intimacy.tone ?? 3}/3（事毕须立刻归位温存）`
          : '【私密】未解禁（端庄矜持；对出暗号方才解禁）',
      );
    }


    // 只看与自己有关的：在场的、或点了名的
    const sceneNames = (() => {
      const names = [];
      const vId = viewer || 'husband';
      const meV2 = world.actors?.[vId];
      if (meV2?.name) names.push(meV2.name);
      for (const a of Object.values(world.actors || {})) {
        if (a && !a.dead && meV2 && a.location === meV2.location && a.name && a.id !== vId) names.push(a.name);
      }
      return names;
    })();
    const relevant = (text) => {
      const t = String(text || '');
      if (!sceneNames.length) return false;
      // 独处（身边没别人）时，相公的旧账自己都得记得
      if (sceneNames.length <= 1) return true;
      // 有旁人在场：只有点了在场者名字的才算他们知道的事
      return sceneNames.some((n) => t.includes(n));
    };

    const promises = (world.promises || [])
      .filter((p) => p && !p.done && !isBogusMarriage(p.text))
      .filter((p) => relevant(p.text));
    if (promises.length > 0) {
      const items = promises
        .slice(0, 3)
        .map((p) => `第${p.due}日「${String(p.text || '').slice(0, 30)}」${day > Number(p.due) ? '（已逾期）' : '（未到期）'}`);
      lines.push(`【待兑现】${items.join('；')}`);
    }

    // 差事与实务（沈婉儿打理内宅中馈、产业筹备与掌柜伙计分派事务）：主母与经办人必须清清楚楚！
    try {
      const activeTasks = (world.tasks || [])
        .filter((t) => t && t.status === 'doing' && (sceneNames.length <= 1 || sceneNames.some((n) => (t.name || '').includes(n) || (t.who || '').includes(n) || n === '沈婉儿' || n === '小翠')))
        .slice(-6);
      if (activeTasks.length > 0) {
        const tItems = activeTasks.map((t) => `【${t.name || t.who || '经办'}】${t.what}（第${t.dueDay || day}日完成）`);
        lines.push(`【当前督办要务与差事】${tItems.join('；')} —— 经办主事与主母心中有数，面对相公垂询当从容据实回禀！`);
      }
    } catch { /* 忽略 */ }

    // 约定：约好某日某时见面，到点她会自己上门
    try {
      const nowHour = day * 24 + hour;
      // 同一人同一时刻只保留最新那条（后写的覆盖先写的），避免自相矛盾的约定堆在一起
      const alone = sceneNames.length <= 1;
      const raw2 = (world.appointments || []).filter((a) =>
        a && Number(a.day) * 24 + Number(a.hour) >= nowHour
        && (alone || sceneNames.includes(String(a.name || ''))),
      );
      const latest = new Map();
      for (const a of raw2) {
        const key = `${a.day}-${a.hour}-${a.name}`;
        latest.set(key, a); // 后出现的覆盖前面的
      }
      const aps = [...latest.values()]
        .sort((a, b) => Number(a.day) * 24 + Number(a.hour) - (Number(b.day) * 24 + Number(b.hour)))
        .slice(0, 3);
      if (aps.length > 0) {
        lines.push(
          `【约定】${aps
            .map((a) => `第${a.day}日${a.hour}时 ${a.name}${a.text ? `（${a.text}）` : ''}`)
            .join('；')} —— **只有当事人本人在场时才可提起；旁人一概不知**（"明日晌午雅阁，妾身记着呢"）。`,
        );
      }
    } catch {
      /* 忽略 */
    }

    // 势力与线索：复仇/翻案线的进度账本
    try {
      const fs2 = Object.values(world.factions || {});
      if (fs2.length > 0) {
        lines.push(`【势力】${fs2.map((f) => `${f.name} ${Number(f.relation) >= 0 ? '+' : ''}${Math.round(Number(f.relation) || 0)}`).join(' · ')}`);
      }
      // 线索同样按人过滤：独处时自己全知道；有旁人在场只提与他有关的
      const aloneC = sceneNames.length <= 1;
      const cls = (world.clues || [])
        .filter((c) => {
          const t = String(c?.text || '');
          if (!t) return false;
          if (aloneC) return true;
          return sceneNames.some((n) => t.includes(n));
        })
        .slice(-4);
      if (cls.length > 0) {
        lines.push(`【线索】${cls.map((c) => String(c.text || '').slice(0, 30)).join('；')}`);
      }
    } catch {
      /* 忽略 */
    }

    // 「她与相公的约」：把当前这个角色自己的约定单独拎出来，否则她根本不会主动提
    try {
      const meId =
        roleName === '傲娇助手'
          ? 'waner'
          : Object.entries(world.actors || {}).find(([, a]) => a?.role === roleName)?.[0];
      const meActor = meId ? world.actors?.[meId] : null;
      const mine = (world.appointments || []).filter(
        (a) => a && meActor && (a.actorId === meId || a.name === meActor.name),
      );
      if (mine.length > 0) {
        lines.push(
          `【她与相公的约】${mine
            .map((a) => `第${a.day}日${a.hour}时 在${world.places?.[a.place]?.name || a.place || '老地方'}${a.text ? `（${a.text}）` : ''}`)
            .join('；')} —— 这是她自己应下的，见面时要主动提起。`,
        );
      }
    } catch {
      /* 忽略 */
    }

    // 长期记忆：按当前在场人物精准召回与他们的过往旧事（经相似度去重后 12 条互不重复的核心旧事，更省 token 且不健忘）
    try {
      const husLoc = world.actors?.husband?.location;
      const presentIds = Object.values(world.actors || {})
        .filter((a) => a && !a.dead && a.id !== 'husband' && a.location === husLoc)
        .map((a) => a.id);
      const targetIds = presentIds.length > 0 ? presentIds : ['husband'];
      const mems = recallMemories(world, targetIds, { limit: 12 });
      if (mems.length > 0) {
        lines.push(`【与在场之人的过往旧事（铁定事实，必须牢记）】${mems.join('；')}`);
      }
    } catch {
      /* 忽略 */
    }

    const pending = (world.pending || []).slice(0, 3);
    if (pending.length > 0) {
      const items = pending.map((p) => `第${p.due}日 ${String(p.desc || '').slice(0, 40)}`);
      lines.push(`【暗涌】${items.join('；')}`);
    }

    return lines.join('\n');
  } catch (err) {
    console.warn('[World] 状态摘要生成失败：', err.message);
    return '';
  }
}
