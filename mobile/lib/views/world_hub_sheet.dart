import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api_client.dart';

/// 国风沙盒一站式交互中枢抽屉（World Hub）
/// 整合：
///   Tab 0: 🗺️ 舆图行止（6 大区宫格 → 房间可视化网格 + 实时在场人物 + 唯一 placeId 精准直达）
///   Tab 1: 📜 眼下风声（红颜密信赴约 / 内宅家事 / 朝政匪患 / 产业度支 + 听新密信 / 静度一日）
///   Tab 2: 👤 一键寻人（内宅妻妾 / 红颜相好 / 皇室后宫 / 朝臣幕僚 + 搜索 + 去找/宣召）
class WorldHubSheet extends StatefulWidget {
  final SurfCoreApiClient api;
  final int initialTab;
  final VoidCallback? onChanged;
  final VoidCallback? onOpenJustice;
  final VoidCallback? onOpenArmy;
  final void Function(String msg)? onToast;

  const WorldHubSheet({
    super.key,
    required this.api,
    this.initialTab = 0,
    this.onChanged,
    this.onOpenJustice,
    this.onOpenArmy,
    this.onToast,
  });

  @override
  State<WorldHubSheet> createState() => _WorldHubSheetState();
}

class _WorldHubSheetState extends State<WorldHubSheet> {
  late int _tab; // 0: 地图, 1: 风声, 2: 寻人
  Map<String, dynamic>? _hub;
  bool _loading = true;
  bool _busy = false;

  // Tab 0 状态：当前选中的大区 ID
  String _selectedZoneId = '';

  // Tab 1 状态：风声分类过滤
  String _leadFilter = 'all';

  // Tab 2 状态：寻人阵营 & 搜索
  String _peopleGroup = 'family';
  final TextEditingController _searchCtrl = TextEditingController();
  String _searchQuery = '';

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab.clamp(0, 2);
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final data = await widget.api.fetchWorldHub();
    if (!mounted) return;
    setState(() {
      _hub = data;
      _loading = false;
      final zones = _zonesList();
      if (_selectedZoneId.isEmpty && zones.isNotEmpty) {
        final hereZone = zones.firstWhere(
          (z) => z['isHere'] == true,
          orElse: () => zones.first,
        );
        _selectedZoneId = (hereZone['id'] ?? '').toString();
      }
    });
  }

  List<Map<String, dynamic>> _zonesList() {
    final raw = _hub?['zones'];
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  List<Map<String, dynamic>> _leadsList() {
    final raw = _hub?['leads'];
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  List<Map<String, dynamic>> _peopleList(String group) {
    final p = _hub?['people'];
    if (p is! Map) return const [];
    final raw = p[group];
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  void _notify(String text) {
    if (widget.onToast != null) {
      widget.onToast!(text);
    } else if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(text),
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 3),
        ),
      );
    }
  }

  Future<void> _goPlace(String placeId, String placeName) async {
    if (_busy) return;
    HapticFeedback.lightImpact();
    setState(() => _busy = true);
    final line = await widget.api.goTo(
      placeName.isNotEmpty ? placeName : placeId,
      placeId: placeId,
    );
    if (!mounted) return;
    setState(() => _busy = false);
    widget.onChanged?.call();
    Navigator.of(context).pop();
    if (line != null && line.isNotEmpty) {
      _notify(line);
    } else {
      _notify('未能前往「$placeName」，请稍后再试');
    }
  }

  Future<void> _summonActor(String id, String name) async {
    if (_busy) return;
    HapticFeedback.lightImpact();
    setState(() => _busy = true);
    final ok = await widget.api.summon(id);
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      widget.onChanged?.call();
      Navigator.of(context).pop();
      _notify('已派人宣召「$name」前来见驾。');
    } else {
      _notify('此刻未能宣召「$name」。');
    }
  }

  Future<void> _runQuickAction(String action, {int days = 1}) async {
    if (_busy) return;
    HapticFeedback.mediumImpact();
    setState(() => _busy = true);
    final r = await widget.api.worldQuickAction(action, days: days);
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null && r['ok'] == true) {
      final msg = (r['message'] ?? '已办妥').toString();
      _notify(msg);
      widget.onChanged?.call();
      await _load();
    } else {
      final err = (r?['error'] ?? '暂未触发新动静').toString();
      _notify(err);
    }
  }

  Color _parseColor(dynamic hex, Color fallback) {
    final s = (hex ?? '').toString().trim();
    if (s.startsWith('0x')) {
      final v = int.tryParse(s.substring(2), radix: 16);
      if (v != null) return Color(v);
    }
    return fallback;
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bg = isDark ? const Color(0xFF14161F) : const Color(0xFFF8FAFC);
    final cardBg = isDark ? const Color(0xFF1D202D) : Colors.white;
    final borderCol = isDark
        ? Colors.white.withValues(alpha: 0.09)
        : const Color(0xFFE2E8F0);
    final textPrimary = isDark ? Colors.white : const Color(0xFF0F172A);
    final textSub = isDark ? Colors.white60 : const Color(0xFF64748B);

    final hud = (_hub?['hud'] is Map) ? Map<String, dynamic>.from(_hub!['hud'] as Map) : const <String, dynamic>{};
    final inviteCount = (hud['inviteCount'] is int) ? hud['inviteCount'] as int : 0;

    return Container(
      height: MediaQuery.of(context).size.height * 0.84,
      decoration: BoxDecoration(
        color: bg,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.35),
            blurRadius: 20,
            offset: const Offset(0, -4),
          ),
        ],
      ),
      child: Column(
        children: [
          // 顶部把手
          Container(
            margin: const EdgeInsets.only(top: 10, bottom: 8),
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: isDark ? Colors.white24 : Colors.black12,
              borderRadius: BorderRadius.circular(2),
            ),
          ),

          // 顶部 3 页签切换 + 关闭
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
            child: Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      color: isDark ? const Color(0xFF1E2230) : const Color(0xFFE2E8F0),
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Row(
                      children: [
                        _buildTopTab(0, '🗺️ 舆图行止', 0, isDark),
                        _buildTopTab(1, '📜 眼下风声', inviteCount, isDark),
                        _buildTopTab(2, '👤 一键寻人', 0, isDark),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                InkWell(
                  onTap: () => Navigator.of(context).pop(),
                  borderRadius: BorderRadius.circular(18),
                  child: Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: isDark ? Colors.white10 : Colors.black.withValues(alpha: 0.06),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(Icons.close_rounded, size: 19, color: textSub),
                  ),
                ),
              ],
            ),
          ),

          if (_busy)
            const LinearProgressIndicator(
              minHeight: 2,
              color: Color(0xFF8B5CF6),
            ),

          const SizedBox(height: 6),

          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: Color(0xFF8B5CF6)))
                : _hub == null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text('暂未拉取到舆图数据', style: TextStyle(color: textSub)),
                            const SizedBox(height: 10),
                            FilledButton(
                              onPressed: _load,
                              child: const Text('重试'),
                            ),
                          ],
                        ),
                      )
                    : _tab == 0
                        ? _buildMapTab(isDark, cardBg, borderCol, textPrimary, textSub)
                        : _tab == 1
                            ? _buildLeadsTab(isDark, cardBg, borderCol, textPrimary, textSub)
                            : _buildPeopleTab(isDark, cardBg, borderCol, textPrimary, textSub),
          ),
        ],
      ),
    );
  }

  Widget _buildTopTab(int idx, String label, int badge, bool isDark) {
    final active = _tab == idx;
    return Expanded(
      child: GestureDetector(
        onTap: () {
          if (_tab != idx) {
            HapticFeedback.selectionClick();
            setState(() => _tab = idx);
          }
        },
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: active
                ? (isDark ? const Color(0xFF8B5CF6) : Colors.white)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(11),
            boxShadow: active
                ? [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: isDark ? 0.25 : 0.08),
                      blurRadius: 6,
                      offset: const Offset(0, 2),
                    ),
                  ]
                : null,
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                  color: active
                      ? (isDark ? Colors.white : const Color(0xFF6D28D9))
                      : (isDark ? Colors.white70 : const Color(0xFF475569)),
                ),
              ),
              if (badge > 0) ...[
                const SizedBox(width: 4),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEC4899),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    '$badge',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  // ── Tab 0: 两级可视化地图 ─────────────────────────────────────────
  Widget _buildMapTab(
    bool isDark,
    Color cardBg,
    Color borderCol,
    Color textPrimary,
    Color textSub,
  ) {
    final zones = _zonesList();
    if (zones.isEmpty) {
      return Center(child: Text('暂无可用地域', style: TextStyle(color: textSub)));
    }
    final activeZone = zones.firstWhere(
      (z) => (z['id'] ?? '').toString() == _selectedZoneId,
      orElse: () => zones.first,
    );
    final roomsRaw = activeZone['rooms'];
    final rooms = (roomsRaw is List)
        ? roomsRaw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : const <Map<String, dynamic>>[];
    final accentColor = _parseColor(activeZone['color'], const Color(0xFF8B5CF6));

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
      children: [
        // 一级大区宫格（6 大区）
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text(
            '第一步 · 选择地域大区',
            style: TextStyle(
              color: textSub,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          itemCount: zones.length,
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            childAspectRatio: 2.35,
          ),
          itemBuilder: (ctx, i) {
            final z = zones[i];
            final zid = (z['id'] ?? '').toString();
            final selected = zid == (activeZone['id'] ?? '').toString();
            final isHere = z['isHere'] == true;
            final invCount = (z['inviteCount'] is int) ? z['inviteCount'] as int : 0;
            final zColor = _parseColor(z['color'], const Color(0xFF8B5CF6));

            return InkWell(
              onTap: () {
                HapticFeedback.selectionClick();
                setState(() => _selectedZoneId = zid);
              },
              borderRadius: BorderRadius.circular(14),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 160),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: selected
                      ? zColor.withValues(alpha: isDark ? 0.22 : 0.12)
                      : cardBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: selected ? zColor : borderCol,
                    width: selected ? 1.5 : 1.0,
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Row(
                      children: [
                        Text((z['icon'] ?? '📍').toString(), style: const TextStyle(fontSize: 15)),
                        const SizedBox(width: 5),
                        Expanded(
                          child: Text(
                            (z['title'] ?? '').toString(),
                            style: TextStyle(
                              color: textPrimary,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        if (invCount > 0)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                            decoration: BoxDecoration(
                              color: const Color(0xFFEC4899),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '💌$invCount',
                              style: const TextStyle(color: Colors.white, fontSize: 9.5, fontWeight: FontWeight.w700),
                            ),
                          )
                        else if (isHere)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                            decoration: BoxDecoration(
                              color: zColor.withValues(alpha: 0.22),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '在此',
                              style: TextStyle(color: zColor, fontSize: 9.5, fontWeight: FontWeight.w700),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      (z['subtitle'] ?? '').toString(),
                      style: TextStyle(color: textSub, fontSize: 10.5),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
            );
          },
        ),

        const SizedBox(height: 14),

        // 二级房间网格
        Row(
          children: [
            Text(
              '第二步 · 点房间一步直达（${activeZone['title']} · ${rooms.length} 处）',
              style: TextStyle(
                color: textSub,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),

        GridView.builder(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          itemCount: rooms.length,
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            childAspectRatio: 1.85,
          ),
          itemBuilder: (ctx, i) {
            final rm = rooms[i];
            final rid = (rm['id'] ?? '').toString();
            final rName = (rm['name'] ?? rid).toString();
            final shortName = (rm['shortName'] ?? rName).toString();
            final isCurrent = rm['current'] == true;
            final hasInvite = rm['hasInvite'] == true;
            final occsRaw = rm['occupants'];
            final occs = (occsRaw is List)
                ? occsRaw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
                : const <Map<String, dynamic>>[];

            return InkWell(
              onTap: () => _goPlace(rid, rName),
              borderRadius: BorderRadius.circular(14),
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: isCurrent
                      ? accentColor.withValues(alpha: isDark ? 0.20 : 0.11)
                      : cardBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: hasInvite
                        ? const Color(0xFFEC4899)
                        : (isCurrent ? accentColor : borderCol),
                    width: (hasInvite || isCurrent) ? 1.4 : 1.0,
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            shortName,
                            style: TextStyle(
                              color: textPrimary,
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        if (hasInvite)
                          const Text('💌', style: TextStyle(fontSize: 13))
                        else if (isCurrent)
                          Icon(Icons.my_location_rounded, size: 14, color: accentColor),
                      ],
                    ),
                    const Spacer(),
                    if (occs.isEmpty)
                      Text(
                        '清静无人',
                        style: TextStyle(
                          color: textSub.withValues(alpha: 0.7),
                          fontSize: 11,
                        ),
                      )
                    else
                      Wrap(
                        spacing: 4,
                        runSpacing: 3,
                        children: occs.take(3).map((o) {
                          final oInv = o['hasInvite'] == true;
                          return Container(
                            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                            decoration: BoxDecoration(
                              color: oInv
                                  ? const Color(0xFFEC4899).withValues(alpha: 0.18)
                                  : (isDark ? Colors.white10 : const Color(0xFFF1F5F9)),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              (o['name'] ?? '').toString(),
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: oInv ? FontWeight.w700 : FontWeight.w500,
                                color: oInv
                                    ? const Color(0xFFEC4899)
                                    : (isDark ? Colors.white70 : const Color(0xFF334155)),
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                  ],
                ),
              ),
            );
          },
        ),
      ],
    );
  }

  // ── Tab 1: 眼下风声 / 案头待办 ────────────────────────────────────
  Widget _buildLeadsTab(
    bool isDark,
    Color cardBg,
    Color borderCol,
    Color textPrimary,
    Color textSub,
  ) {
    final allLeads = _leadsList();
    final filtered = _leadFilter == 'all'
        ? allLeads
        : allLeads.where((l) => (l['category'] ?? '') == _leadFilter).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
      children: [
        // 顶部优雅推进双钮（手机上直接收密信 / 静度一日，免切后台）
        Row(
          children: [
            Expanded(
              child: InkWell(
                onTap: _busy ? null : () => _runQuickAction('admirer_letter'),
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 12),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      colors: isDark
                          ? const [Color(0xFF4C1D42), Color(0xFF3B1D5A)]
                          : const [Color(0xFFFDF2F8), Color(0xFFF5F3FF)],
                    ),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: const Color(0xFFEC4899).withValues(alpha: 0.45),
                    ),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Text('💌', style: TextStyle(fontSize: 16)),
                      const SizedBox(width: 6),
                      Text(
                        '听新红颜密信',
                        style: TextStyle(
                          color: isDark ? const Color(0xFFF9A8D4) : const Color(0xFFBE185D),
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: InkWell(
                onTap: _busy ? null : () => _runQuickAction('pass_day', days: 1),
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 12),
                  decoration: BoxDecoration(
                    color: cardBg,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: borderCol),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Text('⏩', style: TextStyle(fontSize: 15)),
                      const SizedBox(width: 6),
                      Text(
                        '静度一日',
                        style: TextStyle(
                          color: textPrimary,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),

        // 分类筛选芯片
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              _buildFilterChip('all', '全部风声', isDark),
              _buildFilterChip('love', '🌸 红颜密约', isDark),
              _buildFilterChip('family', '🏡 内宅家事', isDark),
              _buildFilterChip('court', '🐉 朝政军务', isDark),
              _buildFilterChip('business', '💰 产业度支', isDark),
            ],
          ),
        ),
        const SizedBox(height: 10),

        if (filtered.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 40),
            child: Center(
              child: Text(
                '眼下暂无此类风声，可点上方「听新红颜密信」或「静度一日」推进时局。',
                style: TextStyle(color: textSub, fontSize: 13),
                textAlign: TextAlign.center,
              ),
            ),
          )
        else
          ...filtered.map((lead) {
            final cat = (lead['category'] ?? '').toString();
            final catColor = cat == 'love'
                ? const Color(0xFFEC4899)
                : cat == 'family'
                    ? const Color(0xFF10B981)
                    : cat == 'court'
                        ? const Color(0xFFF59E0B)
                        : const Color(0xFF3B82F6);
            final actionType = (lead['actionType'] ?? 'go').toString();
            final actionLabel = (lead['actionLabel'] ?? '前往').toString();

            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: borderCol),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                        decoration: BoxDecoration(
                          color: catColor.withValues(alpha: 0.16),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          (lead['badge'] ?? '').toString(),
                          style: TextStyle(
                            color: catColor,
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const Spacer(),
                      FilledButton.tonal(
                        onPressed: () {
                          if (actionType == 'justice') {
                            Navigator.of(context).pop();
                            widget.onOpenJustice?.call();
                          } else if (actionType == 'army') {
                            Navigator.of(context).pop();
                            widget.onOpenArmy?.call();
                          } else {
                            final pid = (lead['placeId'] ?? '').toString();
                            final pname = (lead['placeName'] ?? '').toString();
                            if (pid.isNotEmpty || pname.isNotEmpty) {
                              _goPlace(pid, pname);
                            }
                          }
                        },
                        style: FilledButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                          minimumSize: const Size(0, 30),
                          backgroundColor: catColor.withValues(alpha: 0.18),
                          foregroundColor: catColor,
                          textStyle: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                        ),
                        child: Text(actionLabel),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    (lead['title'] ?? '').toString(),
                    style: TextStyle(
                      color: textPrimary,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if ((lead['desc'] ?? '').toString().isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      (lead['desc'] ?? '').toString(),
                      style: TextStyle(color: textSub, fontSize: 12, height: 1.4),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ],
              ),
            );
          }),
      ],
    );
  }

  Widget _buildFilterChip(String key, String label, bool isDark) {
    final active = _leadFilter == key;
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: ChoiceChip(
        label: Text(label, style: TextStyle(fontSize: 11.5, fontWeight: active ? FontWeight.w700 : FontWeight.w500)),
        selected: active,
        onSelected: (_) => setState(() => _leadFilter = key),
        visualDensity: VisualDensity.compact,
        selectedColor: const Color(0xFF8B5CF6).withValues(alpha: isDark ? 0.35 : 0.18),
      ),
    );
  }

  // ── Tab 2: 一键寻人四大阵营 ───────────────────────────────────────
  Widget _buildPeopleTab(
    bool isDark,
    Color cardBg,
    Color borderCol,
    Color textPrimary,
    Color textSub,
  ) {
    final groups = [
      ('family', '🏡 内宅妻妾'),
      ('lovers', '🌸 红颜相好'),
      ('royal', '👑 皇室后宫'),
      ('officials', '⚖️ 朝臣幕僚'),
    ];
    final list = _peopleList(_peopleGroup).where((a) {
      if (_searchQuery.isEmpty) return true;
      final q = _searchQuery.toLowerCase();
      return (a['name'] ?? '').toString().toLowerCase().contains(q)
          || (a['role'] ?? '').toString().toLowerCase().contains(q)
          || (a['placeName'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return Column(
      children: [
        // 搜索框
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 2, 14, 8),
          child: TextField(
            controller: _searchCtrl,
            onChanged: (v) => setState(() => _searchQuery = v.trim()),
            style: TextStyle(color: textPrimary, fontSize: 13.5),
            decoration: InputDecoration(
              hintText: '搜索姓名、身份或所在地点…',
              hintStyle: TextStyle(color: textSub, fontSize: 13),
              prefixIcon: Icon(Icons.search_rounded, size: 19, color: textSub),
              suffixIcon: _searchQuery.isNotEmpty
                  ? IconButton(
                      icon: Icon(Icons.close_rounded, size: 17, color: textSub),
                      onPressed: () {
                        _searchCtrl.clear();
                        setState(() => _searchQuery = '');
                      },
                    )
                  : null,
              isDense: true,
              filled: true,
              fillColor: cardBg,
              contentPadding: const EdgeInsets.symmetric(vertical: 9),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: BorderSide(color: borderCol),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: BorderSide(color: borderCol),
              ),
            ),
          ),
        ),

        // 四阵营页签
        SizedBox(
          height: 36,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            children: groups.map((g) {
              final active = _peopleGroup == g.$1;
              final cnt = _peopleList(g.$1).length;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text('${g.$2} ($cnt)', style: TextStyle(fontSize: 11.5, fontWeight: active ? FontWeight.w700 : FontWeight.w500)),
                  selected: active,
                  onSelected: (_) => setState(() => _peopleGroup = g.$1),
                  visualDensity: VisualDensity.compact,
                  selectedColor: const Color(0xFF8B5CF6).withValues(alpha: isDark ? 0.35 : 0.18),
                ),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 8),

        // 人物列表
        Expanded(
          child: list.isEmpty
              ? Center(child: Text('未找到匹配人物', style: TextStyle(color: textSub)))
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(14, 0, 14, 24),
                  itemCount: list.length,
                  itemBuilder: (ctx, i) {
                    final a = list[i];
                    final id = (a['id'] ?? '').toString();
                    final name = (a['name'] ?? '').toString();
                    final role = (a['role'] ?? '').toString();
                    final placeId = (a['placeId'] ?? '').toString();
                    final placeName = (a['placeName'] ?? '去向不明').toString();
                    final preg = (a['pregnancyText'] ?? '').toString();
                    final hasInv = a['hasInvite'] == true;
                    final canSummon = a['canSummon'] == true;
                    final isFemale = (a['gender'] ?? 'female') == 'female';

                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(11),
                      decoration: BoxDecoration(
                        color: cardBg,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: hasInv ? const Color(0xFFEC4899) : borderCol,
                          width: hasInv ? 1.3 : 1.0,
                        ),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 20,
                            backgroundColor: isFemale
                                ? const Color(0xFFEC4899).withValues(alpha: 0.18)
                                : const Color(0xFF3B82F6).withValues(alpha: 0.18),
                            child: Text(
                              name.isNotEmpty ? name.substring(0, 1) : '人',
                              style: TextStyle(
                                color: isFemale ? const Color(0xFFEC4899) : const Color(0xFF3B82F6),
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Text(
                                      name,
                                      style: TextStyle(
                                        color: textPrimary,
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    if (role.isNotEmpty) ...[
                                      const SizedBox(width: 6),
                                      Flexible(
                                        child: Text(
                                          role,
                                          style: TextStyle(color: textSub, fontSize: 11.5),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                    ],
                                    if (hasInv) ...[
                                      const SizedBox(width: 4),
                                      const Text('💌', style: TextStyle(fontSize: 12)),
                                    ],
                                  ],
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  '📍 $placeName${preg.isNotEmpty ? ' · 🤱$preg' : ''}',
                                  style: TextStyle(color: textSub, fontSize: 11.5),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 6),
                          Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              SizedBox(
                                height: 28,
                                child: FilledButton(
                                  onPressed: placeId.isEmpty && placeName.isEmpty
                                      ? null
                                      : () => _goPlace(placeId, placeName),
                                  style: FilledButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(horizontal: 10),
                                    backgroundColor: const Color(0xFF8B5CF6),
                                    textStyle: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                                  ),
                                  child: Text(isFemale ? '去找她' : '去找他'),
                                ),
                              ),
                              if (canSummon) ...[
                                const SizedBox(height: 4),
                                SizedBox(
                                  height: 26,
                                  child: OutlinedButton(
                                    onPressed: () => _summonActor(id, name),
                                    style: OutlinedButton.styleFrom(
                                      padding: const EdgeInsets.symmetric(horizontal: 10),
                                      side: BorderSide(color: borderCol),
                                      textStyle: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                                    ),
                                    child: const Text('宣召'),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
