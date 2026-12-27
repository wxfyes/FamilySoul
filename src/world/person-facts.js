/**
 * 某个人的"底细"：他本人该知道、别人一问就该对得上的事实。
 *
 * 为什么要有：陆羽（新角色）账上未婚、有自己的一座小院，
 * 但被点名说话时，这些事实没进他的嘴，于是他只能编"天字三号房"。
 *
 * 产出唯一，谁用谁读：NPC 代演、她的身份卡、以后看板都能用这一句。
 */

const MARITAL = {
  single: '未婚',
  married: '已婚',
  widowed: '寡居',
  concubine: '侧室',
};

export function personFacts(world, actorId) {
  const a = world?.actors?.[actorId];
  if (!a) return '';

  const bits = [];

  // ① 婚配与名分
  const spouse = a.spouse ? world.actors?.[a.spouse] : null;
  if (spouse && !spouse.dead) {
    const roleText = a.role || '内眷';
    bits.push(`婚配：已婚（${roleText}），夫君是${spouse.name}。`);
  } else if (a.marital && MARITAL[a.marital]) {
    bits.push(`婚配：${MARITAL[a.marital]}。`);
  } else if (a.household) {
    bits.push('婚配：已婚（府内眷属）。');
  } else {
    bits.push('婚配：未婚。');
  }

  // ② 出身与家世亲族（查世家豪门与父母谱系，绝不容大模型凭空脑补死爹死夫）
  if (a.id === '临江_gentry_1_小姐' || a.name === '崔婉宁') {
    const f = world.actors?.['临江_gentry_1_老爷'];
    const m = world.actors?.['临江_gentry_1_夫人'];
    const fName = f?.name || '崔文远';
    const mName = m?.name || '崔知微';
    bits.push(`家世门第：临江大商士绅崔府千金，父亲是${fName}老爷，母亲是${mName}夫人，父母俱在、家资殷实。系崔府登门提亲、相公纳聘八十两正经迎纳为侧室过门，清清白白黄花闺秀出阁，绝非再嫁，断无亡夫亡父！`);
  } else if (a.id === 'waner' || a.name === '沈婉儿') {
    bits.push('家世门第：名门落魄千金，父亲沈老太爷曾任官宦，相公落难相扶，明媒正娶结发正妻。');
  } else if (a.id === 'yunnia' || a.name === '林芸娘') {
    bits.push('家世门第：紫阳山茶农林老汉之女，清清白白采茶闺女，相公仗义相助后明礼迎纳为二房如夫人。');
  } else if (typeof a.id === 'string' && /^(princess_|prince_|empress_|consort_)/.test(a.id)) {
    const emp = world.actors?.emperor;
    const empName = emp?.name || '萧景隆';
    const princesses = Object.values(world.actors || {})
      .filter((x) => x && !x.dead && String(x.id || '').startsWith('princess_'))
      .map((x) => `${x.title || x.label || '公主'}·${x.name}（${x.id === 'princess_zhaoyang' ? '天子长姐' : '天子胞妹'}）`);
    const princes = Object.values(world.actors || {})
      .filter((x) => x && !x.dead && String(x.id || '').startsWith('prince_'))
      .map((x) => `${x.title || x.label || '皇子'}·${x.name}`);
    const selfKin = a.id === 'princess_zhaoyang'
      ? `你是当朝天子${empName}（${emp?.age || 25}岁）的亲长姐，称天子「皇弟/陛下」，绝非天子女儿，严禁喊父皇！`
      : (a.id.startsWith('princess_')
        ? `你是当朝天子${empName}（${emp?.age || 25}岁）的嫡亲胞妹，称天子「皇兄」，绝非天子女儿，严禁喊父皇！`
        : '');
    bits.push(`皇室宗亲：${selfKin}大乾当朝天子${empName}（${emp?.age || 25}岁）一脉${princes.length ? `，皇子亲王有${princes.join('、')}` : ''}${princesses.length ? `，同辈公主姐妹唯有${princesses.join('、')}（均为先帝之女、天子皇姐皇妹，严禁虚构其他公主或错喊父皇）` : ''}。`);
  } else if (typeof a.id === 'string' && a.id.includes('_gentry_')) {
    const parts = a.id.split('_');
    const city = parts[0];
    const num = parts[2];
    const fId = `${city}_gentry_${num}_老爷`;
    const mId = `${city}_gentry_${num}_夫人`;
    const f = world.actors?.[fId];
    const m = world.actors?.[mId];
    if (f || m) {
      bits.push(`家世亲族：${city}士绅名门${f?.name ? `，父亲是${f.name}` : ''}${m?.name ? `，母亲是${m.name}` : ''}。`);
    }
  }

  // ② 住处（自有/租住/客栈，按 residence 推；没有就按 home 推）
  const res = a.residence;
  const resPlace = res?.placeId ? world.places?.[res.placeId] : (a.home ? world.places?.[a.home] : null);
  if (res?.type === 'own' && resPlace) bits.push(`住处：自有民宅「${resPlace.name}」。`);
  else if (res?.type === 'rent' && resPlace) bits.push(`住处：租住「${resPlace.name}」。`);
  else if (res?.type === 'family' && resPlace) bits.push(`住处：寄居「${resPlace.name}」。`);
  else if (res?.type === 'inn') bits.push('住处：暂住客栈，没有自己的宅子。');
  else if (resPlace) bits.push(`住处：「${resPlace.name}」。`);
  else bits.push('住处：没有固定的宅子。');

  // ③ 差事与东家
  if (/知县|县令|知府|巡抚|县丞|通判/.test(String(a.role || '')) || a.id === 'county_magistrate') {
    bits.push(`身份官阶：朝廷命官（${a.role || '知县'}）。若王相公已受朝廷实授官职（都司/参将/总兵/提督），官品远在七品知县之上，知县执下属礼自称「下官/文达/卑职」，敬称相公「大人/总兵大人/都司大人」；绝不可直呼贤契或少掌柜！`);
  } else if (a.workplace) {
    const ownerName = a.employer ? (world.actors?.[a.employer]?.name || '') : '';
    bits.push(`差事：在「${a.workplace}」做${a.role || '伙计'}${ownerName ? `，东家是${ownerName}` : ''}。`);
  }

  // ④ 此刻所在
  const here = world.places?.[a.location]?.name;
  if (here) bits.push(`此刻在「${here}」。`);

  return `【你的底细】${bits.join('')}`;
}
