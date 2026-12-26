"""模型目标表格导入导出（CSV / XLSX，纯标准库实现，不引入运行时依赖）。

表格首行为表头，每行一个目标；导入时支持中文表头或英文字段名。
"""
from __future__ import annotations

import base64
import binascii
import csv
import io
import json
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

from ..core.errors import bad_request

FORMAT_VERSION = 1
MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 500
_XLSX_MAX_XML_BYTES = 20 * 1024 * 1024
_REDACTED = "<REDACTED>"

_XML_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


@dataclass(frozen=True)
class Column:
    header: str
    key: str
    kind: str = "text"
    width: int = 16


COLUMNS: list[Column] = [
    Column("目标名称", "name", "text", 24),
    Column("Base URL", "base_url", "text", 34),
    Column("模型名", "model", "text", 26),
    Column("API Key", "api_key", "text", 24),
    Column("接入类型", "provider", "text", 12),
    Column("备注", "notes", "text", 36),
    Column("超时（秒）", "timeout_sec", "float", 12),
    Column("采集服务端指标", "metrics_enabled", "bool", 16),
    Column("Metrics 地址", "metrics_url", "text", 30),
    Column("TLS 校验", "tls_verify", "bool", 12),
    Column("自定义 CA 路径", "ca_cert_path", "text", 24),
    Column("自定义请求头", "extra_headers", "headers", 30),
    Column("多模态支持", "vision_supported", "bool", 12),
    Column("GPU 卡数", "gpu_count", "int", 12),
    Column("GPU 型号", "gpu_model", "text", 24),
    Column("单卡显存（GB）", "vram_per_gpu_gb", "float", 16),
    Column("张量并行 TP", "tensor_parallel", "int", 14),
    Column("量化方式", "quantization", "text", 12),
    Column("最大上下文长度", "max_model_len", "int", 18),
    Column("SLO 成功率下限（%）", "slo.success_rate_min", "float", 20),
    Column("SLO TTFT P95（ms）", "slo.ttft_p95_ms", "float", 20),
    Column("SLO TPOT P95（ms/token）", "slo.tpot_p95_ms", "float", 22),
    Column("SLO E2E P95（ms）", "slo.e2e_p95_ms", "float", 20),
    Column("SLO KV Cache 上限", "slo.kv_cache_usage_max", "float", 20),
    Column("SLO 队列上限", "slo.queue_max", "int", 16),
    Column("SLO 连续失败阈值", "slo.consecutive_fail_threshold", "int", 20),
]
COL_BY_KEY = {c.key: c for c in COLUMNS}
REQUIRED_KEYS = ["name", "base_url", "model"]


def _norm_header(value: str) -> str:
    return str(value or "").replace("\ufeff", "").strip().rstrip("*").strip().lower()


_HEADER_ALIASES: dict[str, str] = {}
for _col in COLUMNS:
    _HEADER_ALIASES[_norm_header(_col.header)] = _col.key
    _HEADER_ALIASES[_norm_header(_col.key)] = _col.key
# 常见简写
_HEADER_ALIASES.update(
    {
        _norm_header("SLO-成功率下限（%）"): "slo.success_rate_min",
        _norm_header("SLO-TTFT P95（ms）"): "slo.ttft_p95_ms",
        _norm_header("SLO-TPOT P95（ms/token）"): "slo.tpot_p95_ms",
        _norm_header("SLO-E2E P95（ms）"): "slo.e2e_p95_ms",
        _norm_header("SLO-KV Cache 上限"): "slo.kv_cache_usage_max",
        _norm_header("SLO-队列上限"): "slo.queue_max",
        _norm_header("SLO-连续失败阈值"): "slo.consecutive_fail_threshold",
        _norm_header("超时(秒)"): "timeout_sec",
        _norm_header("单卡显存(GB)"): "vram_per_gpu_gb",
    }
)


def _col_letter(index: int) -> str:
    out = ""
    n = index + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _col_index(ref: str) -> int:
    letters = "".join(ch for ch in str(ref) if ch.isalpha()).upper()
    if not letters:
        return -1
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def _clean_text(value) -> str:
    return _CTRL_RE.sub("", str(value if value is not None else ""))


def _fmt_num(value) -> str:
    if value is None or isinstance(value, bool):
        return ""
    if isinstance(value, int):
        return str(value)
    try:
        f = float(value)
    except Exception:
        return _clean_text(value)
    if f.is_integer():
        return str(int(f))
    return format(f, "g")


def _fmt_bool(value) -> str:
    if value is None:
        return ""
    return "是" if bool(value) else "否"


def _fmt_headers(value) -> str:
    if not isinstance(value, dict) or not value:
        return ""
    items = [(str(k), str(v)) for k, v in value.items()]
    if any((";" in k or ";" in v or "\n" in k or "\n" in v) for k, v in items):
        return json.dumps(dict(items), ensure_ascii=False)
    return "; ".join(f"{k}: {v}" for k, v in items)


def rows_from_targets(targets: list[dict]) -> list[list[str]]:
    rows: list[list[str]] = [[c.header for c in COLUMNS]]
    for item in targets:
        slo = item.get("slo") if isinstance(item.get("slo"), dict) else {}
        row: list[str] = []
        for col in COLUMNS:
            if col.key.startswith("slo."):
                raw = slo.get(col.key[4:])
            else:
                raw = item.get(col.key)
            if col.key == "extra_headers":
                cell = _fmt_headers(raw)
            elif col.kind == "bool":
                cell = _fmt_bool(raw)
            elif col.kind in ("int", "float"):
                cell = _fmt_num(raw)
            elif col.key == "api_key":
                cell = _clean_text(raw if raw not in (None, "") else _REDACTED)
            else:
                cell = _clean_text(raw)
            row.append(cell)
        rows.append(row)
    return rows


def rows_to_csv_bytes(rows: list[list[str]]) -> bytes:
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, lineterminator="\r\n")
    for row in rows:
        writer.writerow([_clean_text(c) for c in row])
    return buf.getvalue().encode("utf-8-sig")


def _csv_text_to_rows(text: str) -> list[list[str]]:
    try:
        reader = csv.reader(io.StringIO(text))
        return [[str(c) for c in row] for row in reader]
    except csv.Error as exc:
        raise bad_request(f"CSV 文件无法解析：{exc}", "INVALID_IMPORT_FILE") from exc


def csv_bytes_to_rows(data: bytes) -> list[list[str]]:
    if b"\x00" in data[:4096]:
        raise bad_request("CSV 文件内容不是文本格式", "INVALID_IMPORT_FILE")
    text = None
    for enc in ("utf-8-sig", "gb18030"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise bad_request("CSV 文件编码无法识别，请在 Excel/WPS 中另存为 CSV UTF-8 后重试", "INVALID_IMPORT_FILE")
    return _csv_text_to_rows(text)


def rows_to_xlsx_bytes(rows: list[list[str]], sheet_name: str = "模型目标") -> bytes:
    cols = []
    for idx, col in enumerate(COLUMNS):
        cols.append(f'<col min="{idx + 1}" max="{idx + 1}" width="{col.width}" customWidth="1"/>')
    sheet_rows: list[str] = []
    for r_idx, row in enumerate(rows, start=1):
        cells: list[str] = []
        for c_idx, value in enumerate(row):
            ref = f"{_col_letter(c_idx)}{r_idx}"
            text = escape(_clean_text(value))
            style = ' s="1"' if r_idx == 1 else ""
            cells.append(f'<c r="{ref}" t="inlineStr"{style}><is><t xml:space="preserve">{text}</t></is></c>')
        sheet_rows.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    last_col = _col_letter(max(len(rows[0]) - 1 if rows else 0, 0))
    dimension = f"A1:{last_col}{max(len(rows), 1)}"
    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<worksheet xmlns="{_XML_NS}">'
        f'<dimension ref="{dimension}"/>'
        '<sheetViews><sheetView workbookViewId="0">'
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
        "</sheetView></sheetViews>"
        '<sheetFormatPr defaultRowHeight="15"/>'
        f'<cols>{"".join(cols)}</cols>'
        f'<sheetData>{"".join(sheet_rows)}</sheetData>'
        "</worksheet>"
    )
    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<styleSheet xmlns="{_XML_NS}">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/></font>'
        "</fonts>"
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        "</cellXfs>"
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        "</styleSheet>"
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<workbook xmlns="{_XML_NS}" xmlns:r="{_REL_NS}">'
        f'<sheets><sheet name="{escape(sheet_name)}" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )
    wb_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<Relationships xmlns="{_PKG_REL_NS}">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        "</Relationships>"
    )
    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<Relationships xmlns="{_PKG_REL_NS}">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        "</Types>"
    )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels_xml)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels_xml)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return out.getvalue()


def _read_zip_member(zf: zipfile.ZipFile, name: str) -> bytes:
    info = zf.getinfo(name)
    if info.file_size > _XLSX_MAX_XML_BYTES:
        raise bad_request("Excel 文件内容过大，无法解析", "INVALID_IMPORT_FILE")
    return zf.read(name)


def _first_sheet_path(names: set[str], zf: zipfile.ZipFile) -> str:
    try:
        wb = ET.fromstring(_read_zip_member(zf, "xl/workbook.xml"))
        sheet = wb.find(f".//{{{_XML_NS}}}sheet")
        rid = sheet.get(f"{{{_REL_NS}}}id") if sheet is not None else None
        if rid and "xl/_rels/workbook.xml.rels" in names:
            rels = ET.fromstring(_read_zip_member(zf, "xl/_rels/workbook.xml.rels"))
            for rel in rels:
                if rel.get("Id") == rid:
                    target = str(rel.get("Target") or "").lstrip("/")
                    if target and not target.startswith("xl/"):
                        target = "xl/" + target
                    if target in names:
                        return target
    except Exception:
        pass
    candidates = sorted(n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))
    if not candidates:
        raise bad_request("Excel 文件中未找到工作表", "INVALID_IMPORT_FILE")
    return candidates[0]


def _shared_strings(zf: zipfile.ZipFile, names: set[str]) -> list[str]:
    if "xl/sharedStrings.xml" not in names:
        return []
    root = ET.fromstring(_read_zip_member(zf, "xl/sharedStrings.xml"))
    out: list[str] = []
    for si in root.findall(f"{{{_XML_NS}}}si"):
        out.append("".join((t.text or "") for t in si.iter(f"{{{_XML_NS}}}t")))
    return out


def _xlsx_cell_text(cell: ET.Element, shared: list[str]) -> str:
    ctype = cell.get("t") or ""
    if ctype == "inlineStr":
        is_el = cell.find(f"{{{_XML_NS}}}is")
        if is_el is None:
            return ""
        return "".join((t.text or "") for t in is_el.iter(f"{{{_XML_NS}}}t"))
    if ctype == "s":
        raw = cell.findtext(f"{{{_XML_NS}}}v") or ""
        try:
            idx = int(raw)
        except ValueError:
            return ""
        return shared[idx] if 0 <= idx < len(shared) else ""
    if ctype == "b":
        raw = (cell.findtext(f"{{{_XML_NS}}}v") or "").strip().lower()
        return "是" if raw in ("1", "true") else "否"
    return cell.findtext(f"{{{_XML_NS}}}v") or ""


def xlsx_bytes_to_rows(data: bytes) -> list[list[str]]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = set(zf.namelist())
            sheet_path = _first_sheet_path(names, zf)
            shared = _shared_strings(zf, names)
            root = ET.fromstring(_read_zip_member(zf, sheet_path))
            rows: list[list[str]] = []
            for row_el in root.findall(f".//{{{_XML_NS}}}sheetData/{{{_XML_NS}}}row"):
                cells = row_el.findall(f"{{{_XML_NS}}}c")
                if not cells:
                    continue
                values: dict[int, str] = {}
                next_idx = 0
                for cell in cells:
                    ref = cell.get("r") or ""
                    idx = _col_index(ref)
                    if idx < 0:
                        idx = next_idx
                    next_idx = idx + 1
                    values[idx] = _xlsx_cell_text(cell, shared)
                max_idx = max(values) if values else -1
                rows.append([values.get(i, "") for i in range(max_idx + 1)])
            return rows
    except Exception as exc:
        if getattr(exc, "code", ""):
            raise
        raise bad_request("Excel 文件无法解析，请确认是有效的 .xlsx 文件（不支持旧版 .xls）", "INVALID_IMPORT_FILE") from exc


def _parse_bool(value: str, row_no: int, header: str) -> bool:
    v = value.strip().lower()
    if v in ("是", "true", "1", "yes", "y", "开启", "启用", "on"):
        return True
    if v in ("否", "false", "0", "no", "n", "关闭", "禁用", "off"):
        return False
    raise bad_request(f"第 {row_no} 行「{header}」只能填写 是 / 否（或 true / false）", "INVALID_IMPORT_FILE")


def _parse_int(value: str, row_no: int, header: str) -> int:
    try:
        f = float(value)
    except Exception as exc:
        raise bad_request(f"第 {row_no} 行「{header}」需填写整数", "INVALID_IMPORT_FILE") from exc
    if f != int(f):
        raise bad_request(f"第 {row_no} 行「{header}」需填写整数", "INVALID_IMPORT_FILE")
    return int(f)


def _parse_float(value: str, row_no: int, header: str) -> float:
    try:
        return float(value)
    except Exception as exc:
        raise bad_request(f"第 {row_no} 行「{header}」需填写数字", "INVALID_IMPORT_FILE") from exc


def _parse_headers(value: str, row_no: int) -> dict[str, str]:
    text = value.strip()
    if not text:
        return {}
    if text.startswith("{"):
        try:
            obj = json.loads(text)
        except Exception as exc:
            raise bad_request(f"第 {row_no} 行「自定义请求头」JSON 格式不正确", "INVALID_IMPORT_FILE") from exc
        if not isinstance(obj, dict):
            raise bad_request(f"第 {row_no} 行「自定义请求头」应为键值对象", "INVALID_IMPORT_FILE")
        return {str(k).strip(): str(v).strip() for k, v in obj.items() if str(k).strip()}
    headers: dict[str, str] = {}
    for part in re.split(r"[;\n]+", text):
        seg = part.strip()
        if not seg:
            continue
        if ":" not in seg:
            raise bad_request(
                f"第 {row_no} 行「自定义请求头」格式应为 Key: Value，多项用分号分隔",
                "INVALID_IMPORT_FILE",
            )
        key, val = seg.split(":", 1)
        key = key.strip()
        if not key:
            continue
        headers[key] = val.strip()
    return headers


def payload_from_rows(rows: list[list[str]]) -> dict:
    normalized_rows = [[str(c if c is not None else "").strip() for c in row] for row in rows]
    header_idx = -1
    for i, row in enumerate(normalized_rows):
        if any(cell for cell in row):
            header_idx = i
            break
    if header_idx < 0:
        raise bad_request("表格为空，请填写表头和至少一行目标数据", "INVALID_IMPORT_FILE")
    header_row = normalized_rows[header_idx]
    col_map: dict[int, str] = {}
    seen_keys: set[str] = set()
    unknown: list[str] = []
    for idx, raw_header in enumerate(header_row):
        if not raw_header:
            continue
        key = _HEADER_ALIASES.get(_norm_header(raw_header))
        if not key:
            unknown.append(raw_header)
            continue
        if key in seen_keys:
            raise bad_request(f"表头存在重复列：{raw_header}", "INVALID_IMPORT_FILE")
        seen_keys.add(key)
        col_map[idx] = key
    missing = [COL_BY_KEY[k].header for k in REQUIRED_KEYS if k not in seen_keys]
    if missing:
        raise bad_request(
            "表头缺少必填列：" + "、".join(missing) + "。请下载示例模板对照填写。",
            "INVALID_IMPORT_FILE",
        )
    items: list[dict] = []
    for data_idx in range(header_idx + 1, len(normalized_rows)):
        row = normalized_rows[data_idx]
        if not any(cell for cell in row):
            continue
        row_no = data_idx + 1
        item: dict = {}
        slo: dict = {}
        for idx, key in col_map.items():
            val = row[idx] if idx < len(row) else ""
            if val == "":
                continue
            col = COL_BY_KEY[key]
            if col.kind == "bool":
                parsed: object = _parse_bool(val, row_no, col.header)
            elif col.kind == "int":
                parsed = _parse_int(val, row_no, col.header)
            elif col.kind == "float":
                parsed = _parse_float(val, row_no, col.header)
            elif col.kind == "headers":
                parsed = _parse_headers(val, row_no)
            elif key == "provider":
                parsed = val.lower()
            else:
                parsed = val
            if key.startswith("slo."):
                slo[key[4:]] = parsed
            else:
                item[key] = parsed
        if slo:
            item["slo"] = slo
        items.append(item)
    if not items:
        raise bad_request("表格中没有目标数据行（表头下方至少填写一行）", "INVALID_IMPORT_FILE")
    if len(items) > MAX_IMPORT_ROWS:
        raise bad_request(f"单次导入目标数量过多（最多 {MAX_IMPORT_ROWS} 个）", "INVALID_IMPORT_FILE")
    return {"format_version": FORMAT_VERSION, "targets": items}


def decode_table_file(file_name: str, content_base64: str) -> dict:
    if not isinstance(content_base64, str) or not content_base64.strip():
        raise bad_request("缺少导入文件内容", "INVALID_IMPORT_FILE")
    raw_b64 = content_base64.strip()
    if len(raw_b64) > 8 * 1024 * 1024:
        raise bad_request("导入文件过大（最多 5MB）", "INVALID_IMPORT_FILE")
    try:
        raw = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise bad_request("导入文件内容不是合法的 Base64 编码", "INVALID_IMPORT_FILE") from exc
    if not raw:
        raise bad_request("导入文件内容为空", "INVALID_IMPORT_FILE")
    if len(raw) > MAX_IMPORT_BYTES:
        raise bad_request("导入文件过大（最多 5MB）", "INVALID_IMPORT_FILE")
    ext = Path(str(file_name or "")).suffix.lower()
    if ext == ".xls":
        raise bad_request("不支持旧版 .xls，请在 Excel/WPS 中另存为 .xlsx 或 .csv 后导入", "INVALID_IMPORT_FILE")
    if ext == ".xlsx" or (not ext and raw[:2] == b"PK"):
        rows = xlsx_bytes_to_rows(raw)
    elif ext == ".csv" or not ext:
        rows = csv_bytes_to_rows(raw)
    else:
        raise bad_request("仅支持 .xlsx / .csv 表格文件（或 .json 备份文件）", "INVALID_IMPORT_FILE")
    return payload_from_rows(rows)


def template_target() -> dict:
    return {
        "name": "示例推理服务目标",
        "base_url": "http://127.0.0.1:8000/v1",
        "model": "qwen2-vl-2b-awq",
        "api_key": _REDACTED,
        "provider": "auto",
        "notes": "请按实际环境修改；API Key 可填明文或保留 <REDACTED> 占位",
        "timeout_sec": 60,
        "metrics_enabled": True,
        "metrics_url": "",
        "tls_verify": True,
        "ca_cert_path": "",
        "extra_headers": {"X-Example": "value"},
        "vision_supported": True,
        "gpu_count": 1,
        "gpu_model": "NVIDIA GeForce RTX 3060",
        "vram_per_gpu_gb": 12,
        "tensor_parallel": 1,
        "quantization": "AWQ",
        "max_model_len": 8192,
        "slo": {
            "success_rate_min": 95,
            "ttft_p95_ms": 3000,
            "tpot_p95_ms": 120,
            "e2e_p95_ms": 15000,
            "kv_cache_usage_max": 0.9,
            "queue_max": 10,
            "consecutive_fail_threshold": 3,
        },
    }
