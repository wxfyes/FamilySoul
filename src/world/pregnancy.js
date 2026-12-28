/**
 * 身孕与生理阶段单一真相源（Pregnancy Single Source of Truth）
 *
 * 原则：
 *   1. 全系统（AI 提示词、手机端胶囊、看板、早报、主动来信）统一从此模块格式化孕期；
 *   2. 严禁粗暴 Math.floor(days / 30) 导致第 30~59 天整月卡死显示「1个月」；
 *   3. 严格遵守现实生理阶段：孕早期（<90天）绝不胡写“胎动踢肚子”，孕中期（>=120天）方初感胎动。
 */

export const GESTATION_DAYS = 280;

export function formatPregnancy(daysInput) {
  const days = Math.max(1, Math.floor(Number(daysInput) || 0));
  const weeks = Math.max(1, Math.ceil(days / 7));
  if (days < 30) {
    return `孕${days}天（第${weeks}周）`;
  }
  const months = Math.floor(days / 30);
  const rem = days % 30;
  if (rem === 0) {
    return `孕满${months}月（第${weeks}周）`;
  }
  return `孕${months}月零${rem}天（第${weeks}周）`;
}

export function formatPregnancyShort(daysInput) {
  const days = Math.max(1, Math.floor(Number(daysInput) || 0));
  if (days < 30) return `孕${days}天`;
  const months = Math.floor(days / 30);
  const rem = days % 30;
  return rem === 0 ? `孕${months}个月` : `孕${months}月${rem}天`;
}

export function pregnancyStageInfo(daysInput) {
  const days = Math.max(1, Math.floor(Number(daysInput) || 0));
  if (days < 90) {
    return {
      stage: 'early',
      label: '孕早期',
      canKick: false,
      visibleBelly: false,
      summary: '孕早期（害喜嗜酸易倦，需静养请平安脉；尚不显怀、绝无胎动）',
    };
  }
  if (days < 180) {
    return {
      stage: 'mid',
      label: '孕中期',
      canKick: days >= 120,
      visibleBelly: true,
      summary: days >= 120
        ? '孕中期（小腹显怀、初感胎动，精神渐稳，可裁制小衣）'
        : '孕中期（害喜渐退、小腹微隆，胎象渐稳）',
    };
  }
  if (days < 266) {
    return {
      stage: 'late',
      label: '孕晚期',
      canKick: true,
      visibleBelly: true,
      summary: '孕晚期（腹大如鼓、胎动明显，须常备稳婆与产房温汤）',
    };
  }
  return {
    stage: 'term',
    label: '足月临盆',
    canKick: true,
    visibleBelly: true,
    summary: '足月待产（瓜熟蒂落，稳婆候命，随时临盆）',
  };
}

/**
 * 按沈婉儿真实孕周阶段生成合情理的温存来信（彻底消灭孕50天乱写“孩儿踢肚子”的穿帮）
 */
export function buildWanerCareText(world, { isNight = false } = {}) {
  const waner = world?.actors?.waner;
  const preg = waner?.pregnancy && !waner.pregnancy.born ? waner.pregnancy : null;
  const day = Number(world?.clock?.day) || 1;
  if (!preg) {
    return isNight
      ? '【正妻·婉儿】：夜深露重，相公在外奔波一整日，小翠已煨好了热参鸡汤，早些回正房歇息吧。'
      : '【正妻·婉儿】：相公政务繁忙，莫要熬坏了身子。府中内务一切安妥，妾身吩咐厨房煨了老鸭汤，候相公回房用膳。';
  }
  const days = Number(preg.days) || 1;
  const stage = pregnancyStageInfo(days);
  const label = formatPregnancy(days);
  if (stage.stage === 'early') {
    const opts = [
      `【正妻·婉儿】：相公在外奔波劳碌，今早郎中来请了平安脉，说胎象安稳（已${label}），只是妾身这几日略有些害喜贪酸。小翠煨了清淡的梅子鸭汤，相公早些回正房歇息吧。`,
      `【正妻·婉儿】：夜色深了，相公莫要再熬神理事。妾身如今${label}，夜里总易犯困，只盼相公早些回正房陪妾身说会儿体己话。`,
    ];
    return opts[day % opts.length];
  }
  if (stage.stage === 'mid') {
    return stage.canKick
      ? `【正妻·婉儿】：相公在外劳碌，如今已${label}，今儿午后腹中孩儿竟轻轻动了两下，倒叫妾身又惊又喜。小翠煨好了参芪老鸭汤，相公早些回正房摸摸看吧。`
      : `【正妻·婉儿】：相公莫太操劳，妾身如今${label}，害喜已轻了许多，白日里还亲手给未出世的孩儿裁了两件软绸小袄。热汤温着，相公早些回房歇脚。`;
  }
  if (stage.stage === 'late') {
    return `【正妻·婉儿】：相公，如今已${label}，腹中孩儿愈发活泼，动静越发明显了。府中产房与稳婆都已安置妥当，只盼相公得空多回正房陪陪妾身。`;
  }
  return `【正妻·婉儿】：相公，算着日子已${label}，随时都要临盆了，稳婆已在偏院候着。外头事忙，相公千万早些回府守着妾身！`;
}

/**
 * 判定母亲是否属于紫禁城皇后 / 六宫妃嫔（非王府内眷）
 * 若怀上相公骨肉：明面上随皇姓封皇嗣养于深宫、天子蒙在鼓里，私下唯相公与娘娘二人知情暗认！
 */
export function isRoyalConsortMother(actor) {
  if (!actor || actor.household) return false;
  const id = String(actor.id || '');
  const role = String(actor.role || '');
  return (
    id === 'empress_shen'
    || id.startsWith('consort_')
    || /皇后|贵妃|淑妃|德妃|贤妃|良妃|兰嫔|美人|婕妤|才人|嫔|昭仪|修仪/.test(role)
  );
}

/**
 * 判定母亲是否属于府外私密外室 / 人妻（非王府内眷且非后宫妃嫔）
 * 同样不混入正妻后院早报，走私密暗认，绝不穿帮。
 */
export function isSecretOuterMother(actor) {
  if (!actor || actor.household) return false;
  return !isRoyalConsortMother(actor);
}

/**
 * 为隐秘诞生的孩子生成雅致名字（皇室随萧姓、府外人妻随母/夫家姓、王府内宅随王姓）
 */
export function pickNewbornName(world, mother, isBoy) {
  const used = new Set(Object.values(world?.actors || {}).map((a) => a?.name).filter(Boolean));
  const royal = isRoyalConsortMother(mother);
  const outer = isSecretOuterMother(mother);

  let pool;
  if (royal) {
    pool = isBoy
      ? ['萧承安', '萧承明', '萧承煜', '萧承瑾', '萧承暄', '萧承景', '萧承珩', '萧承昀']
      : ['萧明昭', '萧明舒', '萧明宁', '萧明锦', '萧明婉', '萧明婳', '萧明瑢', '萧明徽'];
  } else if (outer) {
    const mSur = String(mother?.name || '林').slice(0, 1) || '林';
    pool = isBoy
      ? [`${mSur}景安`, `${mSur}文清`, `${mSur}承远`, `${mSur}明轩`, `${mSur}子谦`]
      : [`${mSur}清婉`, `${mSur}语嫣`, `${mSur}知夏`, `${mSur}令仪`, `${mSur}念安`];
  } else {
    pool = isBoy
      ? ['王承安', '王景行', '王明远', '王文轩', '王子敬', '王清晏', '王允初', '王嘉佑']
      : ['王清宁', '王婉仪', '王明珠', '王知意', '王书瑶', '王安然', '王锦书', '王令仪'];
  }
  const pick = pool.find((n) => !used.has(n));
  if (pick) return pick;
  const sur = royal ? '萧' : (outer ? (String(mother?.name || '林').slice(0, 1) || '林') : '王');
  return `${sur}${isBoy ? '安' : '宁'}${Math.floor(10 + Math.random() * 89)}`;
}
