/**
 * 代演 —— 真人不在场或在场 NPC 需接话时，由一次极小的模型调用替他说一句。
 *
 * 【本文件的铁律】
 * 代演的人设一律由「他与眼前这个人是什么关系」推出来，绝不按角色名硬写死。
 * 同一个于子归：
 *   面对自己媳妇  → 糙汉疼媳妇、动手动脚
 *   面对来求职的  → 工头掌柜，问力气、谈工钱
 *   面对不相干的  → 市井汉子，粗声粗气就事论事
 * 关系来源只有一个：actor.spouse / actor.relations / actor.lovers。
 */

/** 他与听者的关系（唯一出处） */
export function relationOf(actor, hearer) {
  if (!actor || !hearer) return 'outsider';
  const hid = String(hearer.id || '');
  if (!hid) return 'outsider';
  if (actor.spouse && String(actor.spouse) === hid) return 'spouse';
  if (Array.isArray(actor.lovers) && actor.lovers.includes(hid)) return 'lover';

  // 兼顾按 ID 索引与扁平关系结构（NPC 对相公的 relations 往往直接存放在根字段）
  const isHusband = hid === 'husband' || hearer.id === 'me';
  const rel = actor.relations?.[hid]
    || (isHusband && actor.relations?.trust !== undefined ? actor.relations : null)
    || (isHusband && actor.rel?.trust !== undefined ? actor.rel : null)
    || {};

  if (rel.lover || rel.intimacy === 'lover') return 'lover';
  // trust >= 50 且 desire >= 50，或任一超过 70，视为私下心仪之红颜知己
  if ((Number(rel.desire) >= 50 && Number(rel.trust) >= 50) || Number(rel.desire) >= 70) return 'confidante';
  if (Number(rel.trust) >= 50 || Number(rel.desire) >= 30) return 'friend';
  if (actor.id === 'husband' && hearer.household) return 'household';
  if (actor.household && (hid === 'husband' || hearer.id === 'me')) return 'household';
  if (actor.household && hearer.household) return 'household';
  return 'outsider';
}

/** 说话人的行当气质（按身份类别，不按姓名） */
function flavorOf(actor) {
  const text = `${actor?.role || ''} ${actor?.name || ''}`;
  if (/千金|大小姐|小姐|闺秀|贵女/.test(text)) return 'noble_lady';
  if (/知县|县令|知府|官员|通判|同知|巡抚|总兵|县丞|官爷/.test(text)) {
    if (/千金|小姐|闺秀|眷|女|妾|妻/.test(text)) return 'noble_lady';
    return 'official';
  }
  if (/工头|营造|泥瓦|木匠|力工/.test(text)) return 'rough';
  if (/书办|书吏|衙役|吏|先生|夫子/.test(text)) return 'scholar';
  if (/东家|掌柜|少东家|商人|客商/.test(text)) return 'merchant';
  if (/婆|婶|娘|嫂|丫鬟|绣/.test(text)) return 'woman';
  return 'townsfolk';
}

/**
 * @param {object} p
 * @param {object} p.actor 他要演的人（世界里的 actor）
 * @param {object} [p.hearer] 正在跟他说话的人（actor）
 * @param {string[]} p.memories 与他有关的旧事
 * @param {string[]} p.facts 事实清单
 * @param {string} p.hearerName 正在跟他说话的人
 * @param {string} p.hearerPlace 所在地方
 * @param {string} p.said 对方刚说的话
 * @param {string} p.recent 最近几句对话（可选）
 * @returns {{system:string, user:string, maxTokens:number}}
 */
export function buildProxyPrompt({ actor, hearer = null, memories = [], facts = [], hearerName, hearerPlace, said, recent = '' }) {
  const actorName = actor?.name || '王甯';
  const relation = relationOf(actor, hearer);
  const intimate = relation === 'spouse' || relation === 'lover' || relation === 'confidante' || relation === 'household';
  const flavor = flavorOf(actor);
  const who = hearer?.name || hearerName || '对方';

  const lines = [];
  lines.push(`你现在代演「${actorName}」——${actor?.role || '城中人'}。他本人不在线，由你按他的立场说话。`);

  // ① 关系铁律：这是本轮最要紧的一条，写在最前面
  if (relation === 'spouse') {
    lines.push(`【眼前这个人】：${who}，是你的结发夫君。有关起门来的夫妻恩爱与体己话，自然亲近。`);
  } else if (relation === 'lover') {
    lines.push(`【眼前这个人】：${who}，是你的相好意中人。彼此私定情愫，私下共处时亲近温存。`);
  } else if (relation === 'confidante') {
    lines.push(`【眼前这个人】：${who}（王相公/王甯），是你的知心红颜与私下心仪托付之人。你们彼此互有情愫与默契，私下相伴共处一室自有一份心照不宣的亲近、试探与娇嗔；即便碍于外物（如尚未摆平夫家/有正事在身）有所推拒，也当温言软语相劝、半推半就，绝不可假装不认人，绝不可说“认错人了/与您没干系/请回吧”这类绝情昏话！`);
  } else if (relation === 'household') {
    lines.push(`【眼前这个人】：${who}，是府内自家人，说话亲切自然、相互照拂。`);
  } else if (relation === 'friend') {
    lines.push(`【眼前这个人】：${who}（王少掌柜），是熟络交好的知交旧识。说话随和客气，以礼相待。`);
  } else {
    lines.push(`【眼前这个人】：${who}（王少掌柜），是城中茶坊产业的少掌柜，有头有脸。虽无深交，但说话知分寸、客气持重，就事论事，绝不说失礼冷言。`);
  }

  // ② 行当气质（按身份类别与 actor 自身真实资料动态推导，严禁将其他闺秀硬套成杨采儿）
  if (flavor === 'noble_lady') {
    const isYangCaier = actor?.id === 'yangzhenhua' || actorName === '杨采儿';
    const selfTitle = actorName.length >= 2 ? actorName.slice(-2) : actorName;
    if (isYangCaier) {
      lines.push('你是临江知府杨大人的千金杨采儿（十九岁芳华）：性子英姿飒爽、傲娇清高、灵动娇蛮，心底对王相公早生情愫、极重情分。自称用「我/本姑娘/采儿」，称呼对方「你/相公/王甯/提督大人」！');
    } else {
      lines.push(`你是「${actorName}」（${actor?.role || '名门千金'}），绝不是杨采儿或其他人！言谈举止须完全贴合「${actorName}」自身出身与教养，自称用「我/小女子/奴家/${selfTitle}」，称呼王相公为「太保大人/王大人/大帅/王甯」。`);
    }
    lines.push('【情感心性铁律】：');
    lines.push('1. 面对王相公的豪气、真心表白或赞许，表面或有矜持娇羞，心底早已波澜泛起，顺着相公的话自然交流，展现闺阁才女的聪慧与情味；');
    lines.push('2. 【绝对严禁化身公堂审讯官】：私叙对饮之际，严禁死板盘问“盐引编号、落货海口、人证船号”等公文琐事；');
    lines.push('3. 【身份防错】：严禁冒认他人姓名，严禁自称「老夫/本官/下官」，亦不可称相公「东家」。');
  } else if (flavor === 'official') {
    lines.push('你是百里之侯地方官员（知县/县丞等）：举止沉稳持重、通晓朝廷条规与礼法。深知王相公屡平巨寇，乃朝廷实授武勋重臣（官拜从一品提督、正二品总兵、正四品都司，统率大军，佩带金印虎符与尚方敕令），其官阶远在七品知县之上！地方七品官员见之必须恪守大明官场尊卑礼法，执下官之礼，自称「下官/文达/卑职」，恭敬尊称王相公为「大人/总兵大人/提督大人/军门/都司大人」，绝不可居高临下自称本官，绝不可直呼相公贤契、小友或少掌柜！若相公当面亮出兵部官印、虎符或尚方宝剑，必须立即大惊失色、离席肃立下拜迎候，恪尽职守协助办理公牒文书！');
  } else if (flavor === 'rough') {
    lines.push(intimate
      ? '你是营造行的大工头，手上几十号兄弟，嗓门大、力气足；对着自家媳妇会粗声粗气地疼人，会拍胸脯把难处揽下来。'
      : '你是营造行的大工头、酒肆的男掌柜：嗓门大、手脚快、就事论事。来求职的，先看他身板力气、问会什么手艺、谈工钱与吃住；来吃酒的，吆喝一声上酒上菜。');
  } else if (flavor === 'scholar') {
    lines.push(intimate
      ? '你在衙门当差，人前谨饬寡言，回到房里对自家人才有几分软话。'
      : '你在衙门当差，说话谨慎、按规矩来；对外人客客气气，不逾矩。');
  } else if (flavor === 'merchant') {
    lines.push(intimate
      ? '你是做买卖的人，对自家妻室温和体贴，账目上的事也肯与她商量。'
      : '你是做买卖的人：先问客人要什么、多少价、几时交货；客气、精明、不卑不亢。');
  } else if (flavor === 'woman') {
    lines.push(intimate
      ? '你与对方是自家人，说话亲热随意，会念叨柴米、会护短。'
      : '你是市井里的妇人，说话有分寸；对着生客，只答该答的，不热络也不失礼。');
  } else {
    lines.push(intimate
      ? '你与对方是自家人，说话随意亲切，会顾着对方冷暖。'
      : '你是江南市井里活生生的人，有自己的营生与盘算；对生客客气但保持距离。');
  }

  // ③ 通用铁律
  lines.push('铁律：');
  lines.push('1. 只依据下面「事实清单」说话；清单里没有的关系、银钱、去处、承诺，一律不知道，不许编。');
  lines.push('2. 先正面回应对方这句话，再按自己的本分推进一步（招工就谈差事工钱，买卖就谈货价，闲话就接闲话）。');
  lines.push('3. 不许复读陈年旧事；不许替对方说话；不许写旁白。');
  lines.push('4. 只写他自己说的话，一到两句；不要以名字开头。');

  const system = [
    ...lines,
    memories.length ? `旧事记忆：${memories.slice(-4).join('；')}` : '',
    facts.length ? `事实清单：${facts.slice(-6).join('；')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const user = [
    recent ? `刚才你们说的：\n${recent}` : '',
    `此刻在「${hearerPlace || '铺子里'}」。`,
    `${who}说：${said}`,
    intimate
      ? '（就眼前这句话接下去；亲近要像过日子的人，不要写成露骨荤话。）'
      : '（就眼前这句话正面回应；你是他的行当身份，不是他媳妇的丈夫。）',
    `请以「${actorName}」的身份，直接说一到两句。`,
  ]
    .filter(Boolean)
    .join('\n');

  return { system, user, maxTokens: 240 };
}

/** 把代演出来的句子包成台词；失败返回 null */
export function wrapProxyLine(name, raw) {
  let t = String(raw || '').trim();
  if (!t) return null;
  // 去掉模型可能自带的名字前缀 / 引号 / 旁白
  t = t.replace(/^(旁白|解说)[:：]\s*/, '').replace(/^【[^】]*】\s*/, '');
  t = t.replace(new RegExp(`^${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]?\\s*`), '');
  t = t.replace(/^["'“”「」]+|["'“”「」]+$/g, '');
  t = t.split('\n')[0].trim();
  if (!t) return null;
  return `【${name}】：${t}`;
}

/**
 * 记录真人角色离线期间由 AI 代演所产生的言行要务
 */
export function recordProxyActivity(world, actorId, { placeName, said, heard, day, hour, partnerName }) {
  if (!world || !actorId) return;
  world.proxyCatchUps = world.proxyCatchUps || {};
  world.proxyCatchUps[actorId] = Array.isArray(world.proxyCatchUps[actorId]) ? world.proxyCatchUps[actorId] : [];
  world.proxyCatchUps[actorId].push({
    day: day || world.clock?.day || 1,
    hour: hour || world.clock?.hour || 0,
    place: placeName || '城中某处',
    partner: partnerName || '王相公',
    heard: (heard || '').slice(0, 100),
    said: (said || '').slice(0, 150),
    ts: Date.now(),
  });
  if (world.proxyCatchUps[actorId].length > 20) {
    world.proxyCatchUps[actorId] = world.proxyCatchUps[actorId].slice(-20);
  }
}

/**
 * 真人上线时提取长篇履职汇报书（提取后清空）
 */
export function drainProxyCatchUpReport(world, actorId, actorName = '姑娘') {
  if (!world?.proxyCatchUps?.[actorId] || !world.proxyCatchUps[actorId].length) return null;
  const list = world.proxyCatchUps[actorId];
  delete world.proxyCatchUps[actorId];

  const lines = [
    `╔═══════════════════════════════════════════════════════════╗`,
    `       【离线履职全景汇报书 · 神识代演推移纪略】            `,
    `╚═══════════════════════════════════════════════════════════╝`,
    `尊驾离线期间，神识恪守本分，依尊驾性情立场代为应答周旋，要务汇报如下：`,
  ];
  list.forEach((item, idx) => {
    lines.push(`\n${idx + 1}. 【第${item.day}日 ${item.hour}时 · ${item.place}】：与「${item.partner}」商谈。`);
    if (item.heard) lines.push(`   - 对方言道：“${item.heard}”`);
    if (item.said) lines.push(`   - 神识代答：“${item.said}”`);
  });
  lines.push(`\n尊驾此刻肉身已归位，神识退隐，世界推移诸事皆待尊驾亲自定夺执掌！`);
  return lines.join('\n');
}

