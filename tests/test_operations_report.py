from app.services.operations_report import render_operations_csv, render_operations_html


def _sample() -> dict:
    return {
        "days": 7,
        "generated_at": "2026-12-22T10:00:00",
        "scope": {"target_id": "", "all_targets": True},
        "sla": {
            "availability_pct": 98.5,
            "counted_samples": 1200,
            "note": "口径：健康/亚健康计为可用。",
        },
        "incidents": {
            "total": 3,
            "open": 1,
            "mttr_hours": None,
            "by_severity": {"critical": 1, "warning": 2},
            "by_target": {"目标A": 2, "目标B": 1},
            "note": "少于 3 例不给出数值。",
        },
        "capacity": {
            "kv_headroom_pct": 35.2,
            "idle_only": False,
            "note": "余量 = 100 − 占用率。",
        },
        "trend": [
            {"date": "2026-12-20", "availability_pct": 99.0, "sample_count": 600, "incidents": 1},
            {"date": "2026-12-21", "availability_pct": None, "sample_count": 10, "incidents": 2},
        ],
        "data_quality": {"note": "样本不足为 null。"},
    }


def test_csv_has_bom_and_header():
    out = render_operations_csv(_sample())
    assert out.startswith("\ufeff")
    assert "mhsystem 运营周报" in out
    assert "日期,可用性(%),样本数,新增异常" in out
    assert "2026-12-20" in out


def test_csv_missing_value_not_zero():
    out = render_operations_csv(_sample())
    # MTTR 为 None，应显示「—」而不是 0
    assert "MTTR(小时),—" in out
    # 趋势里 availability 为 None 的那行显示「—」
    lines = out.splitlines()
    row21 = [ln for ln in lines if ln.startswith("2026-12-21")]
    assert row21 and ",—," in row21[0]


def test_csv_month_title():
    data = _sample()
    data["days"] = 30
    out = render_operations_csv(data)
    assert "mhsystem 运营月报" in out


def test_html_self_contained_no_external_resource():
    out = render_operations_html(_sample())
    assert "<!DOCTYPE html>" in out
    assert "运营周报" in out
    assert "<style>" in out
    # 无外部资源引用
    assert "http://" not in out and "https://" not in out
    assert "<script" not in out


def test_html_missing_value_not_zero():
    out = render_operations_html(_sample())
    # MTTR None 显示为纯「—」（不带残缺单位），且不能是 0
    assert '>平均恢复 MTTR</div><div class="val">—</div>' in out
    assert '>平均恢复 MTTR</div><div class="val">0' not in out
    # 口径说明随报告导出
    assert "健康/亚健康计为可用" in out
    assert "本报告由本机 mhsystem 生成" in out


def test_html_escapes_target_name():
    data = _sample()
    data["incidents"]["by_target"] = {"<script>alert(1)</script>": 1}
    out = render_operations_html(data)
    assert "<script>alert(1)</script>" not in out
    assert "&lt;script&gt;" in out
