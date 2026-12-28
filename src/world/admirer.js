/**
 * 佳丽正本清源 + 终结站街 + 红颜主动仰慕引擎（Beauties Purification & Proactive Admirer Engine）
 *
 * 解决三大体验痛点：
 *   1. 清除山寨克隆女 NPC（actor_dyn_* 撞名婉儿/芸娘/采云）与离谱的女女婚配（嫁给“金姐/陶姐/熊兰”）；
 *   2. 古风雅名大焕新：将土味/敷衍名字（萧姑/杨阿巧/鲁青/颜菊/刘大嫂/杨小姐等）统一正名为高审美古风雅名；
 *   3. 终结“女人们全在青石板长街站街”：补齐绣坊/胭脂阁/画舫诗社/书院等优雅去处并分配真实室内落脚点；
 *   4. 慕名倾心引擎：按相公太子太保/提督声望，待字才女闺秀与深闺/遇难有夫之妇主动投递香笺求见，并在真实地点候驾！
 */

import { moveActor } from './position.js';

// 受保护的正牌核心女性（绝不改名、绝不误删）
const CORE_FEMALE_IDS = new Set([
  'waner', 'yunnia', 'yunniang', 'yangzhenhua', 'yangcaiyun', 'liuwenxia',
  'zhanjing', 'xiaocui', 'suyingxue', 'princess_jianing', 'princess_zhaoyang',
  'princess_yongning', 'princess_anle', 'empress_shen', 'consort_guifei',
  'consort_shufei', 'consort_defei', 'consort_lanfei', 'consort_meipin',
  'maid_yuzhu', 'maid_qingshuang', 'maid_yunluo', 'npc_5',
  '临江_gentry_1_小姐', '江陵_gentry_2_小姐',
]);

const CORE_CLONE_NAMES = new Set(['婉儿', '沈婉儿', '芸娘', '林芸娘', '采云', '杨采云', '采儿', '杨采儿', '婉言', '静儿', '小翠', '紫嫣', '柳如烟']);

// 高审美古风双字雅名池（84 个不重名雅字）
const ELEGANT_FEMALE_NAMES = [
  '沈清漪', '苏晚晴', '谢知微', '温如玉', '顾怜雪', '秦疏影', '许明昭', '宋徽音',
  '江流苏', '孟扶摇', '楚辞镜', '谢灵犀', '裴凝霜', '阮青黛', '萧语嫣', '林听雨',
  '白芷若', '姜明月', '柳画眉', '陆惊鸿', '程映雪', '傅云裳', '纪轻尘', '叶青岚',
  '颜清浅', '季疏桐', '周南絮', '杜若溪', '岑妙音', '虞清欢', '唐晚照', '夏知夏',
  '薛冰心', '韩墨染', '梁秋水', '莫愁烟', '段玉瑶', '方令仪', '何采薇', '钱云舒',
  '吴楚辞', '郑素问', '冯若水', '陈初霁', '褚云岫', '卫青瓷', '蒋星河', '韩落霞',
  '朱槿初', '秦如故', '尤清越', '许含章', '吕竹影', '施碧落', '张暮雪', '孔令窈',
  '曹月明', '严拂衣', '华清露', '金玉奴', '魏紫衣', '陶然语', '姜幼安', '戚画屏',
  '谢明珠', '邹清歌', '喻晚棠', '柏疏烟', '水云间', '窦春衫', '章素心', '云想容',
  '潘玉环', '葛青萝', '奚若兰', '范倾城', '彭凝脂', '郎如月', '鲁知秋', '韦画楼',
  '昌明慧', '马湘兰', '苗青羽', '凤清音',
];

// 判定土味/怪异/敷衍女名（不含受保护的核心角色）
const UGLY_FEMALE_NAME_RE = /(?:小姐|大嫂|大娘|婆$|姑$|妇$|姐$|妹$|阿巧|阿梅|阿花|阿香|阿兰|阿秀|阿珍|阿娇|阿芳|阿玉|阿桂|阿翠|丫头|粗使|城中人|三娘$|二娘$|四娘$|五娘$|六娘$)|^[\u4e00-\u9fa5]{2}$/;
const FEMALE_SPOUSE_NAME_RE = /(?:姐|妹|娘|婆|姑|兰|芳|梅|杏|桃|荷|秀|娇|翠|花|玉|雪|云|月|霞|琴|莲|菊|桂|红|香|燕|凤|贞|婉|娴)$/;

/** 6 位常驻慕名红颜（3 位待字才女闺秀 + 3 位风韵有夫之妇），有真实背景、住处与主动投书剧情 */
const PRESET_ADMIRERS = [
  {
    id: 'admirer_xiezhiwei',
    name: '谢知微',
    role: '盐商千金·江南才女',
    gender: 'female',
    age: 20,
    city: '临江府',
    location: 'linjiang_pavilion',
    home: 'linjiang_pavilion',
    marital: 'unmarried',
    admirerType: 'maiden',
    desc: '两淮盐商巨贾谢家嫡女，姿容清丽、才情出众，擅诗画茶道。素闻水陆提督王甯平匪安邦之赫赫威名，芳心暗许已久。',
    letterTitle: '听雨画舫素笺邀茗',
    letterText: '【江南才女·谢知微】：（素笺香墨）提督大人钧鉴：小女子谢知微，久仰大人扫平两淮巨匪、救民水火之大义。今午听雨画舫新得一罐明前白茶，不揣冒昧，可敢请大人移步画舫一叙？知微已在临窗雅座焚香候驾。',
  },
  {
    id: 'admirer_gulianxue',
    name: '顾怜雪',
    role: '书院名宿千金',
    gender: 'female',
    age: 18,
    city: '临江府',
    location: 'linjiang_academy',
    home: 'linjiang_academy',
    marital: 'unmarried',
    admirerType: 'maiden',
    desc: '临江崇文书院山长之掌上明珠，冰肌玉骨、温婉羞怯，酷爱兵书史册，最慕少年英雄。',
    letterTitle: '崇文书院赠帕问剑',
    letterText: '【书院千金·顾怜雪】：（并蒂莲香帕夹笺）王大帅台启：怜雪前日于长街遥见大人凯旋英姿，心神久不能平。家父藏有一卷前朝水师古图，怜雪亲手抄录了一份，此刻就在崇文书院静候大人亲来取阅……切莫推辞。',
  },
  {
    id: 'admirer_qinshuying',
    name: '秦疏影',
    role: '绸缎庄少奶奶',
    gender: 'female',
    age: 26,
    city: '临江府',
    location: 'linjiang_rouge',
    home: 'linjiang_rouge',
    marital: 'married',
    spouseName: '赵明诚（北上行商未归）',
    admirerType: 'married_lady',
    desc: '城东锦绣绸缎庄少奶奶，生得眉眼含春、丰姿绰约。夫君常年北上贩货一年难归几回，独自守着铺面常遭恶霸骚扰，暗中极慕提督大人英武可靠。',
    letterTitle: '凝香阁暗递香帕求助',
    letterText: '【绸缎庄少奶奶·秦疏影】：（暗香绣帕）提督大人救命……奴家秦疏影，夫君远在北地行商经年未归，城中恶少竟日日登门逼债滋事。奴家孤苦无依，只在凝香阁雅室备了薄酒清茶，求大人念在孤弱移步做主，奴家必结草衔环以报。',
  },
  {
    id: 'admirer_wenruyu',
    name: '温如玉',
    role: '绣坊美貌娘子',
    gender: 'female',
    age: 25,
    city: '临江府',
    location: 'linjiang_embroidery',
    home: 'linjiang_embroidery',
    marital: 'married',
    spouseName: '陈书生（久病在榻）',
    admirerType: 'married_lady',
    desc: '苏记绣坊最出挑的年轻绣娘，本是举人娘子，因夫君落第缠绵病榻只得出来抛头露面刺绣养家。性情柔顺体贴，眼波流转间自带江南少妇的楚楚风韵。',
    letterTitle: '锦绣坊献绣荷包求庇',
    letterText: '【绣坊娘子·温如玉】：（亲绣龙纹荷包附笺）王大人安好：奴家温如玉，承蒙大人先前整顿市井，绣坊才得免苛捐。奴家连夜赶绣了一枚贴身香囊，不敢擅闯王府，此刻正在锦绣坊内堂候着，不知大人今日可愿赏脸过来看一眼？',
  },
  {
    id: 'admirer_suwanqing',
    name: '苏清璃',
    role: '京城翰林院千金',
    gender: 'female',
    age: 21,
    city: '京城',
    location: 'capital_teahouse',
    home: 'capital_teahouse',
    marital: 'unmarried',
    admirerType: 'maiden',
    desc: '京师翰林学士苏府千金，明艳动人、落落大方，仰慕太子太保敢与崔党权臣抗衡的孤勇铁骨。',
    letterTitle: '京城翠微茶楼红笺相约',
    letterText: '【翰林千金·苏清璃】：（洒金红笺）太保大人尊前：京城闺阁近日皆传大人清肃朝纲、力挽狂澜之风采，清璃心向往之。今午在京城·翠微茶楼（临窗雅座）设茗，愿与大人一叙京华风月，盼大人赐光。',
  },
  {
    id: 'admirer_peiningshuang',
    name: '裴凝霜',
    role: '京官少夫人',
    gender: 'female',
    age: 27,
    city: '京城',
    location: 'capital_teahouse_west',
    home: 'capital_teahouse_west',
    marital: 'married',
    spouseName: '林主事（外放察查）',
    admirerType: 'married_lady',
    tier: 'official',
    desc: '京师户部小吏之妻，冷艳高挑、风姿动人。夫君懦弱惧怕崔党常年外派避祸，她独守空闺且暗中握有崔党侵吞度支的旁证，一心想投靠威权赫赫的太子太保。',
    letterTitle: '翠微西厢密呈暗账求见',
    letterText: '【京官少夫人·裴凝霜】：（密折香笺）太保大人亲启：妾身裴凝霜，夫君远调外省，家中反遭崔党爪牙暗中威逼。妾身手头藏有几页崔府钱粮暗单，愿亲手奉与大人，只求大人庇佑妾身周全。此刻独自在京城·翠微茶楼西厢密室候驾，万望亲临。',
  },
  {
    id: 'admirer_linwanqing',
    name: '林婉清',
    role: '侍郎府年轻二夫人',
    gender: 'female',
    age: 24,
    city: '京城',
    location: 'capital_xiangyun_pavilion',
    home: 'capital_xiangyun_pavilion',
    marital: 'married',
    spouseName: '赵老侍郎（年迈卧病）',
    admirerType: 'married_lady',
    tier: 'official',
    desc: '京师礼部老侍郎新纳不久的年轻如夫人，冰肌玉骨、眉眼含春。老夫年逾花甲久病卧榻，她独守空闺寂寞难耐，自宫宴遥见英武挺拔的太子太保后朝思暮想，甘冒大险托心腹丫鬟暗递香笺邀约私会。',
    letterTitle: '香云茶轩幽阁暗约私叙',
    letterText: '【侍郎府二夫人·林婉清】：（熏香粉笺）王太保大人台鉴：妾身林婉清，前日御宴遥见大人风神如玉，归府后竟夜夜难眠。府中老迈冷清，妾身借口出门上香，此刻正在京城·香云茶轩（二楼幽阁）独酌，大人可愿过来陪妾身说几句体己话？',
  },
  {
    id: 'admirer_songzhilan',
    name: '宋芷兰',
    role: '两淮盐运使千金',
    gender: 'female',
    age: 19,
    city: '临江府',
    location: 'linjiang_pavilion',
    home: 'linjiang_pavilion',
    marital: 'unmarried',
    admirerType: 'maiden',
    tier: 'official',
    desc: '两淮盐运使宋大人嫡女，容貌明艳、性子直爽大胆，看不上满城纨绔，只倾心手握重兵又富甲天下的水陆提督王甯。',
    letterTitle: '听雨画舫香帖邀酒',
    letterText: '【盐运使千金·宋芷兰】：（朱砂洒金帖）王大帅亲启：听闻大帅整顿两淮盐政、威震江南，芷兰佩服得紧！今儿包下了临江·听雨画舫顶层雅座，温了十年女儿红，大帅若不敢来，莫非怕了小女子不成？',
  },
  {
    id: 'admirer_chucijing',
    name: '楚辞镜',
    role: '姑苏丝绸世家少奶奶',
    gender: 'female',
    age: 25,
    city: '临江府',
    location: 'linjiang_rouge',
    home: 'linjiang_rouge',
    marital: 'married',
    spouseName: '陆大少（出海通商经年未归）',
    admirerType: 'married_lady',
    tier: 'gentry',
    desc: '江南第一丝绸世家年轻少奶奶，气质雍容慵懒、曲线玲珑，夫君出海贩丝两年杳无音信。她独掌家业疲惫寂寞，对能护她周全的男儿王甯芳心暗动。',
    letterTitle: '凝香阁苏绣香囊暗许',
    letterText: '【丝绸世家少奶奶·楚辞镜】：（苏绣鸳鸯香囊附信）提督大人安好：妾身楚辞镜，商船蒙大人水师护航才免遭海盗劫掠。这份大恩无以为报，妾身此刻在临江·凝香阁内堂备了江南细点与私藏好酒，愿亲自斟盏谢恩，望大人赏光一叙。',
  },
  {
    id: 'admirer_baizhiruo',
    name: '白芷若',
    role: '城南药庐清纯医女',
    gender: 'female',
    age: 19,
    city: '临江府',
    location: 'linjiang_embroidery',
    home: 'linjiang_embroidery',
    marital: 'unmarried',
    admirerType: 'maiden',
    tier: 'commoner',
    desc: '城南济世药庐老中医的孙女，素衣清丽、眉目如画，精通调理脉象与安神香方。感念提督剿匪护城之恩，暗生情愫却羞于直白表露。',
    letterTitle: '锦绣坊赠安神香袋求见',
    letterText: '【清纯医女·白芷若】：（药香素笺）王大人钧安：民女白芷若听说大人近日军政操劳常熬夜，特采山中合欢花与龙涎配了安神香包。不敢惊动王府大门，此刻正在临江·锦绣坊内堂候着，大人得空过来取可好？',
  },
  {
    id: 'admirer_jiangliusu',
    name: '江流苏',
    role: '运河画舫绝色琴师',
    gender: 'female',
    age: 22,
    city: '临江府',
    location: 'linjiang_pavilion',
    home: 'linjiang_pavilion',
    marital: 'unmarried',
    admirerType: 'maiden',
    tier: 'commoner',
    desc: '名动两淮的清冷琴师，卖艺不卖身，王孙公子千金难求一曲，唯独倾慕平定江淮的英雄王甯，愿为他独奏《凤求凰》。',
    letterTitle: '听雨画舫独奏凤求凰',
    letterText: '【画舫琴师·江流苏】：（冰弦诗笺）王大帅台鉴：流苏平生只敬真英雄。今夜运河月色极好，流苏已遣散旁人，在临江·听雨画舫为您一人留了窗前茶席与一曲《凤求凰》，大帅可愿孤身赴约？',
  },
];

/** 皇室后宫主动密信配置（四位公主 + 三位寂寞勾引太保的绝色妃嫔，每人独居各自寝殿，绝不扎堆电灯泡） */
const ROYAL_ADMIRER_LETTERS = [
  {
    id: 'consort_guifei',
    name: '柳如眉',
    role: '大内宸贵妃',
    city: '京城',
    location: 'palace_yikun',
    admirerType: 'imperial_consort',
    text: '【宸贵妃·柳如眉】：（贴身宫女云萝暗塞香帕密笺）“太保大人……皇上日日忙于朝政，翊坤宫冷清得紧。本宫已屏退左右宫人，此刻独自在紫禁城·翊坤宫温好了桂花酿，大人敢不敢来陪本宫说会儿私房话？”',
  },
  {
    id: 'consort_meipin',
    name: '秦嫣然',
    role: '大内梅美人',
    city: '京城',
    location: 'palace_zhongcui',
    admirerType: 'imperial_consort',
    text: '【梅美人·秦嫣然】：（小太监小春子鬼祟递上胭脂印密信）“王大帅冤家！这吃人的深宫快把奴家憋疯了！奴家已打发宫人出去，此刻独自在紫禁城·钟粹宫暖阁候着，小春子在外头把风——大帅要是真男人，快过来抱抱奴家！”',
  },
  {
    id: 'consort_shufei',
    name: '苏凝香',
    role: '大内淑妃',
    city: '京城',
    location: 'palace_chengqian',
    admirerType: 'imperial_consort',
    text: '【淑妃·苏凝香】：（江南宣纸细字密笺）“王大人安好：妾身虽居深宫，梦里却常回江南烟雨。妾身备了故乡新到的明前碧螺春，此刻独自在紫禁城·承乾宫（淑妃暖阁）静候，不知大人可愿移步一叙乡情？”',
  },
  {
    id: 'princess_zhaoyang',
    name: '萧明月',
    role: '大乾昭阳长公主',
    city: '京城',
    location: 'palace_chuxiu',
    admirerType: 'imperial_princess',
    text: '【昭阳长公主·萧明月】：（金丝玉笺）“太子太保亲启：满朝文武皆是庸碌之辈，唯独王甯你有几分雄主气概。本宫在紫禁城·储秀宫摆下珍珑残局，屏退了旁人，快些过来陪本宫手谈一局。”',
  },
  {
    id: 'princess_yongning',
    name: '萧念瑶',
    role: '大乾永宁公主',
    city: '京城',
    location: 'palace_yonghe',
    admirerType: 'imperial_princess',
    text: '【永宁公主·萧念瑶】：（海棠花瓣夹信）“王大帅！皇兄天天夸你英勇无双，本公主今儿非要亲眼瞧瞧你有多厉害！我在紫禁城·永和宫等你啦，快过来给我讲讲剿匪的故事，不许爽约！”',
  },
  {
    id: 'princess_anle',
    name: '萧晚棠',
    role: '大乾安乐公主',
    city: '京城',
    location: 'palace_jingren',
    admirerType: 'imperial_princess',
    text: '【安乐公主·萧晚棠】：（素雅琴谱笺）“王大人尊前：晚棠新谱了一首《江南春晓》，却总觉少了知音品评。此刻独自在紫禁城·景仁宫焚香抚琴，若大人下朝得闲，可愿移步听晚棠弹奏一曲？”',
  },
];

/** 确保优雅室内去处存在（终结女人们全在青石板长街站街） */
export function ensureElegantLadyVenues(world) {
  world.places = world.places || {};
  const venues = {
    linjiang_embroidery: {
      id: 'linjiang_embroidery',
      name: '临江·锦绣坊·苏记绣庄',
      city: '临江府',
      kind: '绣坊',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['street', 'linjiang_rouge'],
      desc: '临江府最雅致的刺绣坊，锦缎罗绮满架，城中贤淑少妇与绣娘常聚于此飞针走线、谈笑闲叙。',
    },
    linjiang_rouge: {
      id: 'linjiang_rouge',
      name: '临江·凝香阁胭脂铺',
      city: '临江府',
      kind: '胭脂铺',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['street', 'linjiang_embroidery'],
      desc: '城东最负盛名的胭脂水粉名铺，内设珠帘雅室，江南名门闺秀与少奶奶们采买香粉、私语品茗的去处。',
    },
    linjiang_pavilion: {
      id: 'linjiang_pavilion',
      name: '临江·听雨画舫诗社',
      city: '临江府',
      kind: '画舫',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['dock', 'street'],
      desc: '泊于清江烟柳之畔的雕花双层画舫，丝竹悠扬、茶香袅袅，乃临江才女名媛雅集品诗之地。',
    },
    linjiang_academy: {
      id: 'linjiang_academy',
      name: '临江·崇文书院',
      city: '临江府',
      kind: '书院',
      use: 'hall',
      access: 'public_outer',
      exits: ['street'],
      desc: '青砖黛瓦、古桂参天的百年书院，后园设静雅琴室书轩，书香门第千金常来借阅古籍。',
    },
    capital_teahouse: {
      id: 'capital_teahouse',
      name: '京城·翠微茶楼（临窗雅座）',
      city: '京城',
      kind: '茶楼',
      use: 'shop_floor',
      access: 'public_shop',
      public: true,
      exits: ['capital_street', 'capital_teahouse_west'],
      desc: '京师正阳门外最风雅的二层清茶楼临窗雅座，竹帘垂影、琴声暗度，翰林院千金苏清璃独坐品茗候客。',
    },
    capital_teahouse_west: {
      id: 'capital_teahouse_west',
      name: '京城·翠微茶楼西厢密室',
      city: '京城',
      kind: '茶楼雅室',
      use: 'private_room',
      access: 'public_shop',
      public: true,
      exits: ['capital_teahouse', 'capital_street'],
      desc: '翠微茶楼西翼独立清静厢房，隔音严密、檀香袅袅，京官少夫人裴凝霜独候密呈暗账之处。',
    },
    capital_xiangyun_pavilion: {
      id: 'capital_xiangyun_pavilion',
      name: '京城·香云茶轩（二楼幽阁）',
      city: '京城',
      kind: '茶轩幽阁',
      use: 'private_room',
      access: 'public_shop',
      public: true,
      exits: ['capital_street'],
      desc: '京城东市静谧雅致的二层茶轩幽阁，珠帘半卷、暖香微醺，侍郎府年轻二夫人林婉清常借上香之名独酌幽会。',
    },
  };
  for (const [id, pl] of Object.entries(venues)) {
    if (!world.places[id]) {
      world.places[id] = { ...pl, public: true };
    } else {
      world.places[id].name = pl.name;
      world.places[id].desc = pl.desc;
      if (!world.places[id].owner && !world.places[id].public) world.places[id].public = true;
    }
  }
}

/**
 * 佳丽正本清源（挂入 healWorld 幂等执行）
 */
export function purifyWorldBeauties(world) {
  if (!world || !world.actors) return { removedClones: 0, renamed: 0, relocated: 0, fixedSpouses: 0, addedAdmirers: 0 };
  ensureElegantLadyVenues(world);

  let removedClones = 0;
  let renamed = 0;
  let relocated = 0;
  let fixedSpouses = 0;
  let addedAdmirers = 0;

  // 1. 清除山寨克隆女 NPC（actor_dyn_* 撞名正牌婉儿/芸娘/采云等）
  for (const [id, a] of Object.entries(world.actors)) {
    if (!a || CORE_FEMALE_IDS.has(id) || id === 'husband') continue;
    if (id.startsWith('actor_dyn_') && CORE_CLONE_NAMES.has(String(a.name || '').trim()) && !a.household) {
      delete world.actors[id];
      removedClones++;
    }
  }

  // 收集当前已被占用的名字，避免重名
  const usedNames = new Set(Object.values(world.actors).map((a) => a?.name).filter(Boolean));
  let nameCursor = 0;
  const nextElegantName = () => {
    while (nameCursor < ELEGANT_FEMALE_NAMES.length) {
      const cand = ELEGANT_FEMALE_NAMES[nameCursor++];
      if (!usedNames.has(cand)) {
        usedNames.add(cand);
        return cand;
      }
    }
    return null;
  };

  const linjiangIndoorSpots = ['linjiang_embroidery', 'linjiang_rouge', 'linjiang_pavilion', 'linjiang_academy', 'tea_house', 'canal_restaurant'];
  let spotIdx = 0;

  // 2. 清洗离谱女女婚配 + 土味女名雅化 + 终结青石板长街站街
  for (const [id, a] of Object.entries(world.actors)) {
    if (!a || a.dead || a.gender !== 'female' || id === 'husband') continue;
    const isCore = CORE_FEMALE_IDS.has(id) || a.household || a.royal;

    // 2a. 拆除离谱女女婚配（如秋桂嫁给金姐、某人嫁给熊兰/城中人）
    if (a.spouse && a.spouse !== 'husband') {
      const sp = world.actors[a.spouse];
      const spName = String(sp?.name || a.spouse || '');
      const bogusSpouse = !sp
        || sp.gender === 'female'
        || sp.id === a.id
        || /城中人|路人/.test(spName)
        || (sp.gender !== 'male' && FEMALE_SPOUSE_NAME_RE.test(spName));
      if (bogusSpouse) {
        delete a.spouse;
        a.marital = Number(a.age) >= 24 ? 'married' : 'unmarried';
        fixedSpouses++;
      }
    }

    // 2b. 对非核心随机女 NPC 雅化土味/怪异名字（如杨小姐、刘大嫂、秋桂、鲁青、颜菊、萧姑、杨阿巧）
    const nm = String(a.name || '').trim();
    if (!isCore && !id.startsWith('admirer_') && (UGLY_FEMALE_NAME_RE.test(nm) || nm.length < 2)) {
      const pretty = nextElegantName();
      if (pretty) {
        a.name = pretty;
        renamed++;
      }
    }

    // 2c. 终结大街站街：非摊贩/非核心的年轻女子不再全堆在 street（青石板长街）
    const isStreetVendor = /摊贩|货郎|挑担/.test(String(a.role || ''));
    if (!isCore && !isStreetVendor && a.location === 'street') {
      const city = String(a.city || world.places?.[a.home]?.city || '临江府');
      let dest = null;
      if (city === '京城' && world.places.capital_teahouse) {
        dest = 'capital_teahouse';
      } else if (city === '临江府' || !city) {
        if (/绣|绸|衣|娘子/.test(String(a.role || ''))) dest = 'linjiang_embroidery';
        else if (/琴|歌|才女|书/.test(String(a.role || ''))) dest = 'linjiang_pavilion';
        else if (/千金|小姐|闺秀/.test(String(a.role || ''))) dest = 'linjiang_academy';
        else dest = linjiangIndoorSpots[spotIdx++ % linjiangIndoorSpots.length];
      }
      if (dest && world.places[dest]) {
        a.location = dest;
        if (!a.home || a.home === 'street') a.home = dest;
        // 若原本日程指向 street，改配室内优雅作息
        if (!Array.isArray(a.schedule) || a.schedule.length === 0 || a.schedule.every((s) => s?.place === 'street')) {
          const alt = dest === 'linjiang_pavilion' ? 'linjiang_rouge' : 'linjiang_pavilion';
          a.schedule = [
            { at: 9, do: '在阁中品茗理妆', place: dest },
            { at: 14, do: '移步坊间雅集采买香粉', place: world.places[alt] ? alt : dest },
            { at: 19, do: '回房歇息焚香读诗', place: dest },
          ];
        }
        relocated++;
      }
    }
  }

  // 3. 确保预设四界红颜入世，并自愈因旧版地点合并而被误迁至临江茶坊的京城红颜
  for (const spec of PRESET_ADMIRERS) {
    const loc = world.places[spec.location] ? spec.location : (spec.city === '京城' ? 'capital_street' : 'tea_house');
    if (!world.actors[spec.id]) {
      world.actors[spec.id] = {
        id: spec.id,
        name: spec.name,
        role: spec.role,
        gender: 'female',
        age: spec.age,
        city: spec.city,
        location: loc,
        home: loc,
        marital: spec.marital,
        spouseName: spec.spouseName || null,
        admirerType: spec.admirerType,
        origin: 'admirer',
        desc: spec.desc,
        relations: {
          husband: { trust: 62, desire: 42, fear: 0, grievance: 0, favor: 66 },
        },
        schedule: [
          { at: 9, do: '在雅室品茗抚琴理妆', place: loc },
          { at: 15, do: '在轩窗临风远眺，暗盼提督身影', place: loc },
          { at: 20, do: '回闺室剪烛写笺', place: loc },
        ],
      };
      addedAdmirers++;
    } else {
      const cur = world.actors[spec.id];
      // 若为京城红颜且未入临江王府，归位各自独立雅室（不再全挤同一间翠微茶楼或临江茶坊）
      if (spec.city === '京城' && !cur.household && world.places[spec.location]) {
        const wrongPlaces = new Set(['tea_house', 'street', 'capital_teahouse']);
        if (cur.home !== spec.location && (wrongPlaces.has(cur.home) || !world.places[cur.home])) {
          cur.home = spec.location;
        }
        if (cur.location !== spec.location && (wrongPlaces.has(cur.location) || !world.places[cur.location])) {
          cur.location = spec.location;
          relocated++;
        }
        cur.city = '京城';
        if (Array.isArray(cur.schedule) && cur.schedule.some((s) => s?.place !== spec.location)) {
          cur.schedule = [
            { at: 9, do: '在雅室品茗抚琴理妆', place: spec.location },
            { at: 15, do: '在轩窗临风远眺，暗盼提督身影', place: spec.location },
            { at: 20, do: '回闺室剪烛写笺', place: spec.location },
          ];
        }
      }
    }
  }

  // 4. 彻底清街：将青石板长街上成群晃悠的家丁、护院、门房、侍卫、私兵归位各自府邸门房/校场/商号值守，
  //    并将待罪阶下囚（如旧县衙典吏随科 npc_4）收归县衙男牢，不再在大街上瞎逛
  const guardPosts = [
    'husband_room__gate',
    'husband_room__front',
    'husband_room__servant',
    'yang_mansion__gate',
    'canal_restaurant',
    'tea_house',
  ].filter((pid) => world.places[pid]);
  let guardIdx = 0;
  let guardsRelocated = 0;

  for (const [id, a] of Object.entries(world.actors)) {
    if (!a || a.dead || id === 'husband') continue;
    const role = String(a.role || '');
    // 待罪阶下囚绝不可在青石板长街游荡
    if ((/待罪|阶下囚|罪犯|钦犯/.test(role) || a.jailed) && a.location === 'street') {
      const jail = world.places.jail_male ? 'jail_male' : (world.places.capital_prison ? 'capital_prison' : null);
      if (jail) {
        a.location = jail;
        guardsRelocated++;
      }
      continue;
    }
    // 家丁、护院、门房、亲兵、私兵：统一离开青石板长街，归位府邸大门/值房/商号护卫岗
    if (/家丁|护院|门房|侍卫|亲兵|私兵|护卫/.test(role) && a.location === 'street') {
      const ownHome = a.home && a.home !== 'street' && world.places[a.home] ? a.home : null;
      const dest = ownHome || guardPosts[guardIdx++ % Math.max(1, guardPosts.length)] || 'husband_room__gate';
      if (world.places[dest]) {
        a.location = dest;
        if (!a.home || a.home === 'street') a.home = dest;
        const restSpot = world.places.husband_room__servant ? 'husband_room__servant' : dest;
        a.schedule = [
          { at: 7, do: '在府门值房执勤巡守', place: dest },
          { at: 14, do: '巡查院落库房与门禁', place: dest },
          { at: 21, do: '轮班回下房歇息', place: restSpot },
        ];
        guardsRelocated++;
      }
    }
  }

  return { removedClones, renamed, relocated, fixedSpouses, addedAdmirers, guardsRelocated };
}

/**
 * 四界红颜主动投书约见引擎（皇室妃嫔/公主 + 官宦贵妇 + 世家千金 + 百姓良家少妇）
 * 自动将佳人安排在约见地点候驾，并可同步写入鸿雁传书信箱，相公直接点开即可赴约幽会！
 */
export function pickProactiveAdmirerLetter(world, { forceAnyCity = false, preferRoyal = false } = {}) {
  const rep = Number(world.reputation) || 50;
  if (rep < 30 && !forceAnyCity) return null;
  ensureElegantLadyVenues(world);

  const hus = world.actors?.husband;
  const husLoc = hus?.location || 'husband_room';
  const inPalace = String(husLoc).startsWith('palace_');
  const husCity = String(world.places?.[husLoc]?.city || hus?.city || '临江府');

  // 合并四界 16 位候选佳人（皇室妃嫔公主 + 官宦世家百姓）
  const allSpecs = [
    ...ROYAL_ADMIRER_LETTERS.map((r) => ({ ...r, isRoyal: true, letterText: r.text })),
    ...PRESET_ADMIRERS.map((p) => ({ ...p, isRoyal: false })),
  ];

  const valid = allSpecs.filter((spec) => {
    const a = world.actors?.[spec.id];
    if (!a || a.dead || a.jailed || a.household || a.spouse === 'husband') return false;
    if (a.location === husLoc) return false;
    if (inPalace || preferRoyal) return spec.isRoyal;
    if (forceAnyCity) return true;
    // 在京城时：皇室妃嫔公主 + 京城官宦世家红颜混合轮播；在临江时：70% 江南四界佳人 + 30% 皇室快马密信邀回京
    if (husCity === '京城') return spec.city === '京城';
    return spec.city !== '京城' || spec.isRoyal;
  });

  if (valid.length === 0) return null;

  world.flags = world.flags || {};
  const idx = Number(world.flags.admirerRound) || 0;
  const spec = valid[idx % valid.length];
  const actor = world.actors[spec.id];
  const targetLoc = world.places?.[spec.location] ? spec.location : actor.location;

  // 将佳人稳稳安排在约见雅地/御花园/偏殿候驾，并提升对相公的仰慕与情动值
  if (targetLoc && actor.location !== targetLoc) {
    moveActor(world, actor.id, targetLoc, 'world', '赴约雅室候相公');
  }
  actor.relations = actor.relations || {};
  actor.relations.husband = actor.relations.husband || { trust: 65, desire: 48, fear: 0, grievance: 0 };
  actor.relations.husband.trust = Math.max(Number(actor.relations.husband.trust) || 0, 70);
  actor.relations.husband.desire = Math.max(Number(actor.relations.husband.desire) || 0, 56);

  world.flags.admirerRound = idx + 1;
  const placeDisplay = world.places?.[targetLoc]?.name || spec.location;

  // 姓名与地点动态对齐世界活数据：绝不让改名后的角色还发旧名字信件导致「对不上号」
  const liveName = String(actor.name || spec.name);
  const liveRole = String(actor.role || spec.role || '红颜');
  let finalText = String(spec.letterText || '');
  if (spec.name && liveName && spec.name !== liveName) {
    const oldShort = spec.name.length > 2 ? spec.name.slice(-2) : spec.name;
    const newShort = liveName.length > 2 ? liveName.slice(-2) : liveName;
    finalText = finalText.replaceAll(spec.name, liveName).replaceAll(oldShort, newShort);
  }
  // 同步记录赴约邀约事实到角色身上，保证相公进门一问「叫我来作甚」她立刻对得上号、绝不失忆
  actor.pendingInvite = {
    placeId: targetLoc,
    placeName: placeDisplay,
    text: finalText.slice(0, 180),
    day: Number(world.clock?.day) || 1,
    at: Date.now(),
  };
  actor.activity = {
    text: `已发香笺密信在${placeDisplay}独候相公赴约`,
    at: Number(world.clock?.hour) || 12,
    day: Number(world.clock?.day) || 1,
  };

  return {
    speaker: `${liveRole}·${liveName}`,
    actorId: spec.id,
    actorName: liveName,
    isRoyal: Boolean(spec.isRoyal),
    reason: spec.admirerType || 'admirer_letter',
    text: finalText,
    place: placeDisplay,
    placeId: targetLoc,
    isLetter: true,
  };
}

/**
 * 判定一位佳人的红颜密信是否仍处于「待赴约」状态（单一真相源）
 */
export function isInvitePending(actor, nowMs = Date.now(), maxAgeMs = 72 * 3600 * 1000) {
  if (!actor || actor.dead || !actor.pendingInvite) return false;
  if (actor.pendingInvite.fulfilled) return false;
  const age = nowMs - Number(actor.pendingInvite.at || 0);
  if (age >= maxAgeMs || age < 0) return false;
  return true;
}

/**
 * 核销一位佳人的红颜密信待赴约状态（单一写入口）
 * 触发时机：赴约聊上话 / 离开曾赴约过的房间 / 圆房承欢 / 迎娶入府
 */
export function fulfillPendingInvite(world, actor, reason = '已赴约') {
  if (!actor || !actor.pendingInvite || actor.pendingInvite.fulfilled) return false;
  actor.pendingInvite.fulfilled = true;
  actor.pendingInvite.fulfilledAt = Date.now();
  actor.pendingInvite.fulfilledReason = reason;
  // 同步核销 correspondence 里该人未完结的同源密信
  try {
    if (Array.isArray(world?.correspondence)) {
      for (const c of world.correspondence) {
        if (!c || c.status === 'handled' || c.status === 'declined') continue;
        if (c.fromId === actor.id && (c.kind === 'letter' || c.source === '红颜香笺' || c.source === '大内秘传')) {
          c.status = 'handled';
          c.handledAt = Date.now();
        }
      }
    }
  } catch { /* 忽略 */ }
  return true;
}
