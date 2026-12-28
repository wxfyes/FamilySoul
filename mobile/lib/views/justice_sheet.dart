import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api_client.dart';

/// 天牢诏狱 · 清党刑律全流程操作面板（密拿 / 无证安罪名 / 提审取证 / 锦衣卫抄家 / 审判量刑 / 公示天下 / 圣旨升迁）
class JusticeSheet extends StatefulWidget {
  final SurfCoreApiClient api;
  final VoidCallback? onChanged;

  const JusticeSheet({super.key, required this.api, this.onChanged});

  @override
  State<JusticeSheet> createState() => _JusticeSheetState();
}

class _JusticeSheetState extends State<JusticeSheet> {
  static const Color _bg = Color(0xFF0E0F15);
  static const Color _card = Color(0xFF171923);
  static const Color _line = Color(0x18FFFFFF);
  static const Color _gold = Color(0xFFE5B960);
  static const Color _crimson = Color(0xFFEF4444);

  bool _loading = true;
  bool _busy = false;
  int _tab = 0; // 0=清党拿人  1=天牢在押  2=铁案与证物
  Map<String, dynamic>? _data;
  final TextEditingController _searchCtrl = TextEditingController();
  String _searchText = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load({String? search}) async {
    final q = search ?? _searchText;
    if (_data == null) setState(() => _loading = true);
    final res = await widget.api.fetchJustice(search: q);
    if (!mounted) return;
    setState(() {
      _data = res;
      _loading = false;
    });
  }

  List<String> get _chargePresets {
    final raw = _data?['chargePresets'];
    if (raw is List && raw.isNotEmpty) return raw.map((e) => e.toString()).toList();
    return const [
      '贪墨军饷·侵吞国库',
      '结党营私·把持朝政',
      '谋逆通敌·私调兵马',
      '勾结盐枭·私贩官盐',
      '诬陷忠良·篡改底账',
      '欺君罔上·抗旨不遵',
      '莫须有·太保钦定罪名',
    ];
  }

  Future<void> _runAction(Map<String, dynamic> payload, {String title = '太保钧旨回执'}) async {
    if (_busy) return;
    setState(() => _busy = true);
    HapticFeedback.mediumImpact();
    final res = await widget.api.justiceAction(payload);
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (res?['overview'] is Map) {
        _data = Map<String, dynamic>.from(res!['overview'] as Map);
      }
    });
    widget.onChanged?.call();
    if (_searchText.isNotEmpty) {
      _load(search: _searchText);
    }

    final ok = res?['ok'] == true;
    final text = (res?['text'] ?? res?['error'] ?? '操作未响应，请稍后重试').toString();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1A1B25),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: const BorderSide(color: Colors.white12)),
        title: Row(children: [
          Icon(ok ? Icons.gavel_rounded : Icons.error_outline_rounded, color: ok ? _gold : _crimson, size: 22),
          const SizedBox(width: 8),
          Expanded(child: Text(ok ? title : '未能施行', style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700))),
        ]),
        content: SingleChildScrollView(
          child: Text(text, style: const TextStyle(color: Colors.white70, fontSize: 13.5, height: 1.55)),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('知道了', style: TextStyle(color: _gold, fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }

  /// 弹窗：安罪名抓捕下狱（有证无证皆可直接罗织罪名锁拿）
  Future<void> _showArrestDialog(Map<String, dynamic> actor) async {
    final presets = _chargePresets;
    String selected = presets.first;
    final customCtrl = TextEditingController();

    final confirmed = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
        child: StatefulBuilder(builder: (ctx, setSt) {
          return Container(
            decoration: const BoxDecoration(color: Color(0xFF141620), borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('秘拿锁入天牢 · ${actor['name']}', style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
              const SizedBox(height: 4),
              Text('${actor['formerRole'] ?? actor['role'] ?? ''}（无证据亦可直接安罪名拿办，绝不容其烧账串供）',
                  style: const TextStyle(color: Colors.white54, fontSize: 12)),
              const SizedBox(height: 12),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final c in presets)
                  InkWell(
                    onTap: () => setSt(() {
                      selected = c;
                      customCtrl.clear();
                    }),
                    borderRadius: BorderRadius.circular(999),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                      decoration: BoxDecoration(
                        color: selected == c && customCtrl.text.isEmpty ? _crimson.withValues(alpha: 0.25) : const Color(0xFF1F2230),
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: selected == c && customCtrl.text.isEmpty ? _crimson : Colors.white10),
                      ),
                      child: Text(c, style: TextStyle(color: selected == c && customCtrl.text.isEmpty ? Colors.white : Colors.white70, fontSize: 12)),
                    ),
                  ),
              ]),
              const SizedBox(height: 12),
              TextField(
                controller: customCtrl,
                style: const TextStyle(color: Colors.white, fontSize: 13),
                onChanged: (_) => setSt(() {}),
                decoration: InputDecoration(
                  hintText: '或自定义手写罪名（例：私通敌国、谋害钦差、莫须有…）',
                  hintStyle: const TextStyle(color: Colors.white38, fontSize: 12.5),
                  filled: true,
                  fillColor: const Color(0xFF1E202D),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white12)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white12)),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _gold)),
                ),
              ),
              const SizedBox(height: 16),
              InkWell(
                onTap: () {
                  final ch = customCtrl.text.trim().isNotEmpty ? customCtrl.text.trim() : selected;
                  Navigator.pop(ctx, ch);
                },
                borderRadius: BorderRadius.circular(999),
                child: Container(
                  height: 44,
                  width: double.infinity,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    gradient: const LinearGradient(colors: [Color(0xFFEF4444), Color(0xFF991B1B)]),
                  ),
                  child: Text('下令锦衣卫秘拿 ${actor['name']} 入天牢', style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700)),
                ),
              ),
            ]),
          );
        }),
      ),
    );
    customCtrl.dispose();
    if (confirmed == null) return;
    await _runAction({
      'action': 'arrest',
      'actorId': actor['id'],
      'query': actor['name'],
      'charge': confirmed,
    }, title: '锦衣卫密拿入狱');
  }

  /// 弹窗：审判量刑（支持斩立决 / 流放三千里 / 终身监禁 / 革职削籍 + 无证强安罪名）
  Future<void> _showSentenceDialog(Map<String, dynamic> actor) async {
    final presets = _chargePresets;
    final existingCharge = (actor['charge'] ?? '').toString().trim();
    String selectedCharge = existingCharge.isNotEmpty ? existingCharge : presets.first;
    String penalty = 'execute';
    final customCtrl = TextEditingController(text: existingCharge);
    final hasEv = actor['confessed'] == true;

    const penList = [
      {'key': 'execute', 'label': '斩立决', 'sub': '刑场枭首示众', 'color': 0xFFEF4444},
      {'key': 'exile', 'label': '流放三千里', 'sub': '发配边疆充军', 'color': 0xFFF59E0B},
      {'key': 'imprison', 'label': '终身监禁', 'sub': '永锁天牢诏狱', 'color': 0xFF8B5CF6},
      {'key': 'dismiss', 'label': '革职削籍', 'sub': '贬为庶民永不录用', 'color': 0xFF38BDF8},
    ];

    final confirmed = await showModalBottomSheet<Map<String, String>>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
        child: StatefulBuilder(builder: (ctx, setSt) {
          return Container(
            decoration: const BoxDecoration(color: Color(0xFF141620), borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(
                    child: Text('当堂宣判定谳 · ${actor['name']}',
                        style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: (hasEv ? const Color(0xFF10B981) : const Color(0xFFF59E0B)).withValues(alpha: 0.18),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(hasEv ? '铁证已获' : '无证强裁模式',
                        style: TextStyle(color: hasEv ? const Color(0xFF34D399) : const Color(0xFFFBBF24), fontSize: 11, fontWeight: FontWeight.w600)),
                  ),
                ]),
                const SizedBox(height: 6),
                Text(
                  hasEv
                      ? '已取得画押铁证，宣判后张榜公示天下将大获民心！'
                      : '当前尚未取证，您可凭太子太保与尚方宝剑直接安罪名强行定罪，绝不纵虎归山！',
                  style: const TextStyle(color: Colors.white54, fontSize: 12),
                ),
                const SizedBox(height: 14),
                const Text('选择刑罚', style: TextStyle(color: Colors.white70, fontSize: 12.5, fontWeight: FontWeight.w600)),
                const SizedBox(height: 8),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final p in penList)
                    InkWell(
                      onTap: () => setSt(() => penalty = p['key'] as String),
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        width: (MediaQuery.of(ctx).size.width - 48) / 2,
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        decoration: BoxDecoration(
                          color: penalty == p['key'] ? Color(p['color'] as int).withValues(alpha: 0.2) : const Color(0xFF1D1F2C),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: penalty == p['key'] ? Color(p['color'] as int) : Colors.white10),
                        ),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(p['label'] as String, style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 2),
                          Text(p['sub'] as String, style: const TextStyle(color: Colors.white54, fontSize: 11)),
                        ]),
                      ),
                    ),
                ]),
                const SizedBox(height: 14),
                const Text('定罪名目（可点选或手写）', style: TextStyle(color: Colors.white70, fontSize: 12.5, fontWeight: FontWeight.w600)),
                const SizedBox(height: 8),
                Wrap(spacing: 6, runSpacing: 6, children: [
                  for (final c in presets.take(6))
                    InkWell(
                      onTap: () => setSt(() {
                        selectedCharge = c;
                        customCtrl.text = c;
                      }),
                      borderRadius: BorderRadius.circular(999),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: customCtrl.text == c ? _gold.withValues(alpha: 0.2) : const Color(0xFF1E202D),
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: customCtrl.text == c ? _gold : Colors.white10),
                        ),
                        child: Text(c, style: TextStyle(color: customCtrl.text == c ? _gold : Colors.white70, fontSize: 11.5)),
                      ),
                    ),
                ]),
                const SizedBox(height: 10),
                TextField(
                  controller: customCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 13),
                  decoration: InputDecoration(
                    hintText: '输入定罪名目…',
                    hintStyle: const TextStyle(color: Colors.white38, fontSize: 12.5),
                    filled: true,
                    fillColor: const Color(0xFF1E202D),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white12)),
                    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Colors.white12)),
                    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _gold)),
                  ),
                ),
                const SizedBox(height: 16),
                InkWell(
                  onTap: () {
                    final ch = customCtrl.text.trim().isNotEmpty ? customCtrl.text.trim() : selectedCharge;
                    Navigator.pop(ctx, {'penalty': penalty, 'charge': ch});
                  },
                  borderRadius: BorderRadius.circular(999),
                  child: Container(
                    height: 44,
                    width: double.infinity,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(999),
                      gradient: const LinearGradient(colors: [Color(0xFFEF4444), Color(0xFFB91C1C)]),
                    ),
                    child: const Text('掷下朱红令箭 · 立即宣判行刑', style: TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700)),
                  ),
                ),
              ]),
            ),
          );
        }),
      ),
    );
    customCtrl.dispose();
    if (confirmed == null) return;
    await _runAction({
      'action': 'sentence',
      'actorId': actor['id'],
      'query': actor['name'],
      'penalty': confirmed['penalty'],
      'charge': confirmed['charge'],
    }, title: '诏狱明正典刑');
  }

  Future<void> _goCapitalPrison() async {
    HapticFeedback.lightImpact();
    final line = await widget.api.goTo('capital_prison');
    if (!mounted) return;
    Navigator.pop(context);
    widget.onChanged?.call();
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(line ?? '已移步至京师·天牢诏狱（锦衣卫狱）'),
      behavior: SnackBarBehavior.floating,
    ));
  }

  @override
  Widget build(BuildContext context) {
    final summary = (_data?['summary'] as Map?) ?? const {};
    final prisonerCount = (summary['prisonerCount'] as num?)?.toInt() ?? 0;
    final confiscatedSilver = (summary['totalConfiscatedSilver'] as num?)?.toDouble() ?? 0;
    final treasurySilver = (summary['treasurySilver'] as num?)?.toDouble() ?? 0;
    final reputation = (summary['reputation'] as num?)?.toInt() ?? 50;
    final yangPromoted = summary['yangPromoted'] == true;
    final unproclaimed = (summary['unproclaimedCount'] as num?)?.toInt() ?? 0;

    return Container(
      height: MediaQuery.of(context).size.height * 0.88,
      decoration: const BoxDecoration(
        color: _bg,
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      child: Column(
        children: [
          const SizedBox(height: 10),
          Container(width: 40, height: 4, decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(2))),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 12, 8),
            child: Row(children: [
              const Icon(Icons.gavel_rounded, color: _gold, size: 22),
              const SizedBox(width: 8),
              const Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('天牢诏狱 · 清党刑律', style: TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
                  Text('太子太保尚方剑权柄 · 密拿 · 提审 · 抄家 · 量刑 · 公示天下', style: TextStyle(color: Colors.white38, fontSize: 11)),
                ]),
              ),
              IconButton(
                icon: const Icon(Icons.refresh_rounded, color: Colors.white54, size: 20),
                onPressed: () => _load(),
              ),
              IconButton(
                icon: const Icon(Icons.close_rounded, color: Colors.white54, size: 22),
                onPressed: () => Navigator.pop(context),
              ),
            ]),
          ),

          // 顶栏四项实时政绩数据
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(children: [
              _miniStat('在押人犯', '$prisonerCount 人', _crimson),
              const SizedBox(width: 8),
              _miniStat('累计抄银', '${confiscatedSilver.toStringAsFixed(0)} 两', _gold),
              const SizedBox(width: 8),
              _miniStat('朝廷国库', '${treasurySilver.toStringAsFixed(0)} 两', const Color(0xFF34D399)),
              const SizedBox(width: 8),
              _miniStat('民心声望', '$reputation', const Color(0xFF60A5FA)),
            ]),
          ),

          // 顶部双快捷朝政动作（升杨慎之 + 张榜公示天下）
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: Row(children: [
              Expanded(
                child: InkWell(
                  onTap: yangPromoted ? null : () => _runAction({'action': 'promote_yang'}, title: '天子早朝特旨'),
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                    decoration: BoxDecoration(
                      color: yangPromoted ? const Color(0xFF10B981).withValues(alpha: 0.14) : _gold.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: yangPromoted ? const Color(0xFF10B981).withValues(alpha: 0.4) : _gold.withValues(alpha: 0.5)),
                    ),
                    child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(yangPromoted ? Icons.verified_rounded : Icons.history_edu_rounded,
                          color: yangPromoted ? const Color(0xFF34D399) : _gold, size: 15),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          yangPromoted ? '岳父已升户部右侍郎' : '传旨升岳父户部右侍郎',
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: yangPromoted ? const Color(0xFF34D399) : _gold, fontSize: 12, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ]),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: InkWell(
                  onTap: () => _runAction({'action': 'proclaim'}, title: '明发上谕·公示天下'),
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                    decoration: BoxDecoration(
                      color: _crimson.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: _crimson.withValues(alpha: 0.55)),
                    ),
                    child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      const Icon(Icons.campaign_rounded, color: Color(0xFFFCA5A5), size: 16),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          unproclaimed > 0 ? '张榜公示天下 ($unproclaimed案)' : '张榜公示罪行天下',
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ]),
                  ),
                ),
              ),
            ]),
          ),

          // 三标签切换栏
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Row(children: [
              _tabBtn(0, '清党拿人'),
              const SizedBox(width: 8),
              _tabBtn(1, '天牢在押 ($prisonerCount)'),
              const SizedBox(width: 8),
              _tabBtn(2, '铁案与证物'),
            ]),
          ),
          const Divider(color: _line, height: 12),

          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: _gold))
                : _tab == 0
                    ? _buildPurgeTab()
                    : (_tab == 1 ? _buildPrisonTab() : _buildConcludedTab()),
          ),
        ],
      ),
    );
  }

  Widget _miniStat(String label, String val, Color c) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8),
        decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(12), border: Border.all(color: _line)),
        child: Column(children: [
          Text(val, style: TextStyle(color: c, fontSize: 13.5, fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
          const SizedBox(height: 2),
          Text(label, style: const TextStyle(color: Colors.white38, fontSize: 10.5)),
        ]),
      ),
    );
  }

  Widget _tabBtn(int idx, String title) {
    final active = _tab == idx;
    return Expanded(
      child: InkWell(
        onTap: () => setState(() => _tab = idx),
        borderRadius: BorderRadius.circular(10),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? _gold.withValues(alpha: 0.18) : _card,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: active ? _gold : _line),
          ),
          child: Text(title, style: TextStyle(color: active ? _gold : Colors.white60, fontSize: 12.5, fontWeight: active ? FontWeight.w700 : FontWeight.w500)),
        ),
      ),
    );
  }

  Widget _buildPurgeTab() {
    final coreTargets = ((_data?['coreTargets'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final searchResults = ((_data?['searchResults'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final list = _searchText.isNotEmpty ? searchResults : coreTargets;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      children: [
        // 搜全天下任意目标抓捕
        TextField(
          controller: _searchCtrl,
          style: const TextStyle(color: Colors.white, fontSize: 13),
          onSubmitted: (v) {
            _searchText = v.trim();
            _load(search: _searchText);
          },
          decoration: InputDecoration(
            hintText: '搜全天下任意官员或人物姓名直接拿办（如：知县、崔元礼、钱守仁）',
            hintStyle: const TextStyle(color: Colors.white38, fontSize: 12),
            prefixIcon: const Icon(Icons.search_rounded, color: Colors.white38, size: 18),
            suffixIcon: _searchText.isNotEmpty
                ? IconButton(
                    icon: const Icon(Icons.clear_rounded, color: Colors.white54, size: 18),
                    onPressed: () {
                      _searchCtrl.clear();
                      _searchText = '';
                      _load(search: '');
                    },
                  )
                : TextButton(
                    onPressed: () {
                      _searchText = _searchCtrl.text.trim();
                      _load(search: _searchText);
                    },
                    child: const Text('搜人', style: TextStyle(color: _gold, fontSize: 12.5)),
                  ),
            filled: true,
            fillColor: _card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _gold)),
          ),
        ),
        const SizedBox(height: 10),
        if (_searchText.isEmpty)
          const Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: Text('皇帝乾清宫密谕名单 & 崔党核心清查名录（有证无证皆可直接安罪名拿办）：',
                style: TextStyle(color: Colors.white54, fontSize: 11.5)),
          ),
        if (list.isEmpty)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 32),
            child: Center(child: Text('未找到匹配人物', style: TextStyle(color: Colors.white38))),
          ),
        for (final a in list) _buildTargetCard(a),
      ],
    );
  }

  Widget _buildTargetCard(Map<String, dynamic> a) {
    final dead = a['dead'] == true;
    final exiled = a['exiled'] == true;
    final jailed = a['jailed'] != null;
    final confiscated = a['estateConfiscated'] != null;
    final empOrder = (a['emperorListOrder'] as num?)?.toInt() ?? 0;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(14), border: Border.all(color: _line)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text('${a['name'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700)),
          const SizedBox(width: 8),
          Expanded(
            child: Text('${a['formerRole'] ?? a['role'] ?? ''}',
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: Colors.white60, fontSize: 12)),
          ),
          if (empOrder > 0)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(color: _gold.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(999)),
              child: Text('👑 皇帝密谕#$empOrder', style: const TextStyle(color: _gold, fontSize: 10.5, fontWeight: FontWeight.w600)),
            ),
        ]),
        const SizedBox(height: 4),
        Text('所在：${a['place'] ?? '未知'}  ${dead ? '· ☠️ 已正法' : (exiled ? '· ⛓️ 已流放' : (jailed ? '· 🔒 天牢在押' : '· 在任/逍遥中'))}${confiscated ? ' · 💰已抄家' : ''}',
            style: TextStyle(color: dead ? const Color(0xFF94A3B8) : (jailed ? const Color(0xFFFCA5A5) : Colors.white54), fontSize: 11.5)),
        if ((a['desc'] ?? '').toString().isNotEmpty) ...[
          const SizedBox(height: 4),
          Text('${a['desc']}', style: const TextStyle(color: Colors.white38, fontSize: 11.5, height: 1.35)),
        ],
        if (!dead && !exiled) ...[
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 6, children: [
            if (!jailed)
              _actionChip('⛓️ 密拿入天牢', _crimson, () => _showArrestDialog(a)),
            if (!confiscated)
              _actionChip('💰 锦衣卫抄家', _gold, () => _runAction({'action': 'confiscate', 'actorId': a['id'], 'query': a['name']}, title: '锦衣卫查封抄家')),
            _actionChip('⚖️ 直接判刑/斩', const Color(0xFFA78BFA), () => _showSentenceDialog(a)),
          ]),
        ],
      ]),
    );
  }

  Widget _buildPrisonTab() {
    final prisoners = ((_data?['prisoners'] as List?) ?? const []).cast<Map<String, dynamic>>();
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      children: [
        InkWell(
          onTap: _goCapitalPrison,
          borderRadius: BorderRadius.circular(12),
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 14),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              color: const Color(0xFF6366F1).withValues(alpha: 0.16),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF818CF8).withValues(alpha: 0.45)),
            ),
            child: const Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(Icons.directions_walk_rounded, color: Color(0xFFA5B4FC), size: 16),
              SizedBox(width: 6),
              Text('亲临「京师·天牢诏狱」面对面提审犯人', style: TextStyle(color: Color(0xFFC7D2FE), fontSize: 13, fontWeight: FontWeight.w600)),
            ]),
          ),
        ),
        if (prisoners.isEmpty)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 40),
            child: Center(child: Text('天牢诏狱眼下暂无在押要犯\n请切到「清党拿人」锁拿涉案贪官入狱！', textAlign: TextAlign.center, style: TextStyle(color: Colors.white38, height: 1.6))),
          ),
        for (final p in prisoners)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(13),
            decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(14), border: Border.all(color: _crimson.withValues(alpha: 0.3))),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Text('${p['name'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700)),
                const SizedBox(width: 8),
                Expanded(child: Text('原${p['formerRole'] ?? ''}', style: const TextStyle(color: Colors.white54, fontSize: 12), overflow: TextOverflow.ellipsis)),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    color: (p['confessed'] == true ? const Color(0xFF10B981) : const Color(0xFFF59E0B)).withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(p['confessed'] == true ? '已画押取证' : '待提审',
                      style: TextStyle(color: p['confessed'] == true ? const Color(0xFF34D399) : const Color(0xFFFBBF24), fontSize: 11)),
                ),
              ]),
              const SizedBox(height: 5),
              Text('罪名：${(p['charge'] ?? '太保钦定拿办').toString()}${p['estateConfiscated'] != null ? '  ·  💰已抄家' : ''}',
                  style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
              const SizedBox(height: 10),
              Wrap(spacing: 8, runSpacing: 6, children: [
                _actionChip('🔥 诏狱提审取证', const Color(0xFFF97316), () => _runAction({'action': 'interrogate', 'actorId': p['id'], 'query': p['name']}, title: '天牢提审取证入囊')),
                if (p['estateConfiscated'] == null)
                  _actionChip('💰 锦衣卫抄家', _gold, () => _runAction({'action': 'confiscate', 'actorId': p['id'], 'query': p['name']}, title: '锦衣卫查封抄家')),
                _actionChip('⚖️ 审判量刑/斩首', _crimson, () => _showSentenceDialog(p)),
              ]),
            ]),
          ),
      ],
    );
  }

  Widget _buildConcludedTab() {
    final concluded = ((_data?['concluded'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final evidences = ((_data?['evidences'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final summary = (_data?['summary'] as Map?) ?? const {};
    final shenVindicated = summary['shenVindicated'] == true;
    final unpresentedCount = (summary['unpresentedEvidenceCount'] as num?)?.toInt()
        ?? evidences.where((e) => e['presented'] != true).length;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      children: [
        if (unpresentedCount > 0)
          InkWell(
            onTap: _busy ? null : () => _runAction({'action': 'present_evidence'}, title: '乾清宫御前呈递铁证'),
            borderRadius: BorderRadius.circular(12),
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 14),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: _gold.withValues(alpha: 0.16),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: _gold.withValues(alpha: 0.5)),
              ),
              child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                const Icon(Icons.auto_awesome_rounded, color: _gold, size: 16),
                const SizedBox(width: 6),
                Text(
                  shenVindicated
                      ? '向皇上呈递新起获铁证 ($unpresentedCount件) · 御前留档'
                      : '向皇上呈递行囊铁证 ($unpresentedCount件) · 昭雪平反',
                  style: const TextStyle(color: _gold, fontSize: 13, fontWeight: FontWeight.w700),
                ),
              ]),
            ),
          )
        else if (shenVindicated || evidences.isNotEmpty)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 14),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              color: const Color(0xFF10B981).withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.45)),
            ),
            child: const Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(Icons.verified_rounded, color: Color(0xFF34D399), size: 16),
              SizedBox(width: 6),
              Text(
                '现有铁证已全数呈递御前 · 沈家旧案已昭雪平反',
                style: TextStyle(color: Color(0xFF34D399), fontSize: 12.5, fontWeight: FontWeight.w700),
              ),
            ]),
          ),
        const Text('已审结 / 抄家卷宗', style: TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        if (concluded.isEmpty)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 16),
            child: Text('暂无已结案卷宗', style: TextStyle(color: Colors.white38, fontSize: 12.5)),
          ),
        for (final c in concluded)
          Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(12), border: Border.all(color: _line)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Text('${c['name'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700)),
                const SizedBox(width: 8),
                Expanded(child: Text('原${c['formerRole'] ?? ''}', style: const TextStyle(color: Colors.white54, fontSize: 12), overflow: TextOverflow.ellipsis)),
                Text('${(c['verdict'] as Map?)?['penaltyLabel'] ?? (c['dead'] == true ? '已正法' : '已抄家')}',
                    style: const TextStyle(color: _gold, fontSize: 12, fontWeight: FontWeight.w700)),
              ]),
              const SizedBox(height: 4),
              Text('罪名：${c['charge'] ?? '贪墨结党'}${c['estateConfiscated'] != null ? ' · 抄没 ${(c['estateConfiscated'] as Map)['totalSilver']} 两' : ''}',
                  style: const TextStyle(color: Colors.white60, fontSize: 11.5)),
              if (c['estateConfiscated'] == null) ...[
                const SizedBox(height: 8),
                _actionChip('💰 补抄家产充公', _gold, () => _runAction({'action': 'confiscate', 'actorId': c['id'], 'query': c['name']}, title: '锦衣卫查封抄家')),
              ],
            ]),
          ),
        const SizedBox(height: 14),
        Text('随身行囊已起获铁证 (${evidences.length})', style: const TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        for (final ev in evidences)
          Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(10), border: Border.all(color: _line)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                  child: Text(
                    '${ev['name'] ?? ''}',
                    style: TextStyle(
                      color: ev['presented'] == true ? Colors.white70 : _gold,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                  decoration: BoxDecoration(
                    color: (ev['presented'] == true ? const Color(0xFF10B981) : _gold).withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    ev['presented'] == true ? '已呈御览' : '待呈御前',
                    style: TextStyle(
                      color: ev['presented'] == true ? const Color(0xFF34D399) : _gold,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ]),
              if ((ev['note'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 3),
                Text('${ev['note']}', style: const TextStyle(color: Colors.white54, fontSize: 11, height: 1.35)),
              ],
            ]),
          ),
      ],
    );
  }

  Widget _actionChip(String label, Color color, VoidCallback onTap) {
    return InkWell(
      onTap: _busy ? null : onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.16),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: color.withValues(alpha: 0.5)),
        ),
        child: Text(label, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w600)),
      ),
    );
  }
}
