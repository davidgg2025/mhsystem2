"""模型目标表格导入导出（.xlsx / .csv），不依赖第三方 Excel 库。"""

from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

from ..core.errors import AppError, bad_request

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 500
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

# (key, 表头, 别名, 是否必填, 填写说明, 示例, 列宽)
COLUMNS = [
    ("name", "目标名称", ["名称"], True, "目标显示名称，唯一；不超过 100 个字符", "示例推理服务目标", 22),
    ("base_url", "Base URL", ["地址", "接口地址", "服务地址"], True, "OpenAI 兼容接口地址，以 http:// 或 https:// 开头，通常以 /v1 结尾", "http://127.0.0.1:8000/v1", 32),
    ("api_key", "API Key", ["密钥", "Key"], False, "可填明文；保留 <REDACTED> 或留空表示不设置/不修改已有密钥", "<REDACTED>", 24),
    ("model", "模型名", ["模型", "模型名称"], True, "服务上的模型 ID，例如 /v1/models 返回的 id", "qwen2-vl-2b-awq", 24),
    ("gpu_count", "GPU 卡数", ["显卡数", "GPU 数量"], False, "正整数；留空按 1 卡并标记「未确认」", 1, 12),
    ("gpu_model", "GPU 型号", ["显卡型号"], False, "用于展示与每卡归一化参考", "NVIDIA GeForce RTX 3060", 26),
    ("vram_per_gpu_gb", "单卡显存(GB)", ["单卡显存", "显存(GB)"], False, "单卡显存容量，单位 GB", 12, 15),
    ("tensor_parallel", "张量并行(TP)", ["张量并行", "TP"], False, "正整数，默认 1", 1, 15),
    ("quantization", "量化方式", ["量化"], False, "例如 AWQ / GPTQ / FP16", "AWQ", 14),
    ("max_model_len", "最大上下文长度", ["最大上下文", "上下文长度"], False, "正整数；留空可由 /v1/models 自动探测", 8192, 18),
    ("timeout_sec", "超时(秒)", ["超时", "超时时间(秒)"], False, "请求超时时间，1–3600 秒，默认 60", 60, 12),
    ("metrics_url", "Metrics URL", ["Metrics 地址", "指标地址"], False, "vLLM /metrics 完整地址；留空按 Base URL 推导", "", 28),
    ("metrics_enabled", "启用 Metrics", ["启用指标", "Metrics 开关"], False, "true/false 或 是/否；留空按接入类型默认", True, 15),
    ("extra_headers", "额外请求头(JSON)", ["额外请求头", "自定义请求头(JSON)"], False, '键值对象 JSON；留空不设置，例如 {"X-Env":"prod"}', "", 30),
    ("tls_verify", "校验 TLS", ["TLS 校验", "校验 TLS 证书"], False, "true/false 或 是/否；留空默认 true", True, 12),
    ("ca_cert_path", "CA 证书路径", ["CA 证书", "证书路径"], False, "可选，自签证书时填写本机 CA 文件路径", "", 24),
    ("vision_supported", "多模态支持", ["图片支持", "支持多模态"], False, "true/false 或 支持/不支持；留空表示未探测", True, 15),
    ("slo", "SLO(JSON)", ["SLO", "SLO 配置"], False, 'SLO 阈值对象 JSON；留空使用默认 SLO，例如 {"ttft_p95_ms":3000}', "", 28),
    ("provider", "接入类型", ["Provider", "引擎类型", "服务类型"], False, "auto / vllm / sglang / ollama / openai / deepseek / custom；留空默认 auto", "auto", 14),
    ("notes", "备注", ["说明"], False, "补充说明，最多 2000 字符", "请按实际环境修改后导入", 28),
]

COLUMN_BY_KEY = {c[0]: c for c in COLUMNS}
NUMERIC_KEYS = {"gpu_count", "vram_per_gpu_gb", "tensor_parallel", "max_model_len", "timeout_sec"}
BOOL_KEYS = {"metrics_enabled", "tls_verify", "vision_supported"}
JSON_KEYS = {"extra_headers", "slo"}
NUMBER_RE = re.compile(r"^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$")


def _norm_header(text) -> str:
    s = str(text or "").strip().lower()
    s = re.sub(r"[（(]必填[)）]", "", s)
    s = s.replace("*", "").replace("＊", "")
    s = re.sub(r"\s+", "", s)
    return s


HEADER_LOOKUP: dict[str, str] = {}
for _key, _header, _aliases, *_ in COLUMNS:
    for _name in [_key, _header, *_aliases]:
        HEADER_LOOKUP[_norm_header(_name)] = _key


def _clean_text(value) -> str:
    s = "" if value is None else str(value)
    # XML 1.0 不接受大部分控制字符
    return "".join(ch for ch in s if ch in "\t\n\r" or ord(ch) >= 0x20)


def _cell_value(key: str, value):
    """导出时把目标字段转成适合写入工作表的原始值。"""
    if key in JSON_KEYS:
        if isinstance(value, dict) and value:
            return json.dumps(value, ensure_ascii=False)
        return ""
    if key == "api_key":
        return str(value or "")
    if key in BOOL_KEYS:
        return None if value is None else bool(value)
    if key in NUMERIC_KEYS:
        if value is None or value == "":
            return None
        return value
    return "" if value is None else str(value)


class _SharedStrings:
    def __init__(self):
        self.items: list[str] = []
        self._index: dict[str, int] = {}

    def add(self, text: str) -> int:
        if text not in self._index:
            self._index[text] = len(self.items)
            self.items.append(text)
        return self._index[text]

    def xml(self) -> str:
        body = "".join(
            f'<si><t xml:space="preserve">{escape(_clean_text(s))}</t></si>' for s in self.items
        )
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="{len(self.items)}" uniqueCount="{len(self.items)}">'
            f"{body}</sst>"
        )


def _col_letter(idx: int) -> str:
    out = ""
    idx += 1
    while idx:
        idx, rem = divmod(idx - 1, 26)
        out = chr(65 + rem) + out
    return out


def _sheet_xml(rows: list[list], shared: _SharedStrings, *, widths: list[int], freeze: bool = True, auto_filter: bool = False) -> str:
    """rows[0] 为表头（使用表头样式 1），其余为数据行。"""
    cols = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{w}" customWidth="1"/>' for i, w in enumerate(widths)
    )
    row_count = max(len(rows), 1)
    col_count = max(len(rows[0]) if rows else 1, 1)
    dim = f"A1:{_col_letter(col_count - 1)}{row_count}"
    out = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        f'<dimension ref="{dim}"/>',
        "<sheetViews><sheetView workbookViewId=\"0\">",
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' if freeze else "",
        "</sheetView></sheetViews>",
        '<sheetFormatPr defaultRowHeight="18"/>',
    ]
    if cols:
        out.append(f"<cols>{cols}</cols>")
    out.append("<sheetData>")
    for r_idx, row in enumerate(rows, start=1):
        style = 1 if r_idx == 1 else 0
        cells = []
        for c_idx, value in enumerate(row):
            if value is None or value == "":
                continue
            ref = f"{_col_letter(c_idx)}{r_idx}"
            if isinstance(value, bool):
                cells.append(f'<c r="{ref}" s="{style}" t="b"><v>{1 if value else 0}</v></c>')
            elif isinstance(value, (int, float)):
                num = int(value) if isinstance(value, float) and value.is_integer() else value
                cells.append(f'<c r="{ref}" s="{style}"><v>{num}</v></c>')
            else:
                idx = shared.add(_clean_text(value))
                cells.append(f'<c r="{ref}" s="{style}" t="s"><v>{idx}</v></c>')
        out.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    out.append("</sheetData>")
    if auto_filter:
        out.append(f'<autoFilter ref="{dim}"/>')
    out.append("</worksheet>")
    return "".join(out)


def build_workbook(targets: list[dict], *, include_instructions: bool = True) -> bytes:
    """生成包含「模型目标」与「填写说明」两个工作表的 .xlsx 字节流。"""
    shared = _SharedStrings()
    header = [c[1] for c in COLUMNS]
    data_rows: list[list] = [header]
    for item in targets:
        data_rows.append([_cell_value(key, (item or {}).get(key)) for key, *_ in COLUMNS])
    widths = [c[6] for c in COLUMNS]
    sheets = [(data_rows, widths, True)]

    if include_instructions:
        ins_header = ["列名", "是否必填", "填写说明", "示例"]
        ins_rows: list[list] = [ins_header]
        for _key, title, _aliases, required, desc, sample, _w in COLUMNS:
            ins_rows.append([title, "是" if required else "否", desc, sample])
        sheets.append((ins_rows, [24, 10, 68, 30], False))

    sheet_parts = [
        _sheet_xml(rows, shared, widths=ws_widths, freeze=freeze, auto_filter=(idx == 0))
        for idx, (rows, ws_widths, freeze) in enumerate(sheets)
    ]
    sheet_names = ["模型目标", "填写说明"][: len(sheet_parts)]

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + "".join(
            f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(len(sheet_parts))
        )
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
        + "</Types>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
        + "".join(
            f'<sheet name="{escape(name)}" sheetId="{i + 1}" r:id="rId{i + 1}"/>'
            for i, name in enumerate(sheet_names)
        )
        + "</sheets></workbook>"
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + "".join(
            f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>'
            for i in range(len(sheet_parts))
        )
        + f'<Relationship Id="rId{len(sheet_parts) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        + f'<Relationship Id="rId{len(sheet_parts) + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
        + "</Relationships>"
    )
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>'
        '<fills count="3"><fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF24324D"/><bgColor indexed="64"/></patternFill></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>'
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        "</styleSheet>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/styles.xml", styles)
        for i, part in enumerate(sheet_parts):
            zf.writestr(f"xl/worksheets/sheet{i + 1}.xml", part)
        zf.writestr("xl/sharedStrings.xml", shared.xml())
    return buf.getvalue()


def export_xlsx(data: dict) -> bytes:
    return build_workbook(list(data.get("targets") or []), include_instructions=True)


def template_xlsx(data: dict) -> bytes:
    return build_workbook(list(data.get("targets") or []), include_instructions=True)


# ---------------- 解析 ----------------
def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _blank(value) -> bool:
    return value is None or (isinstance(value, str) and value.strip() == "")


def _parse_number(raw: str):
    if NUMBER_RE.fullmatch(raw):
        if re.fullmatch(r"[+-]?\d+", raw):
            return int(raw)
        return float(raw)
    return raw


def _parse_bool(value, label: str) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        if value in (0, 1):
            return bool(value)
        raise ValueError(f"「{label}」应填写 true/false 或 是/否")
    s = str(value).strip().lower()
    if s in {"true", "1", "yes", "y", "是", "支持", "开启", "启用", "on"}:
        return True
    if s in {"false", "0", "no", "n", "否", "不支持", "关闭", "禁用", "off"}:
        return False
    raise ValueError(f"「{label}」应填写 true/false 或 是/否")


def _parse_json_obj(value, label: str) -> dict:
    if isinstance(value, dict):
        return value
    try:
        parsed = json.loads(str(value))
    except Exception as exc:
        raise ValueError(f"「{label}」不是合法的 JSON：{exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError(f"「{label}」应为 JSON 对象（键值对）")
    return parsed


def _rows_to_payload(table_rows: list[list], row_numbers: list[int]) -> dict:
    """table_rows[0] 是表头，其余是数据；返回统一导入负载。"""
    header_cells = table_rows[0]
    mapping: dict[str, int] = {}
    for idx, cell in enumerate(header_cells):
        text = _cell_text(cell).strip()
        if not text:
            continue
        key = HEADER_LOOKUP.get(_norm_header(text))
        if key and key not in mapping:
            mapping[key] = idx
    missing = [c[1] for c in COLUMNS if c[3] and c[0] not in mapping]
    if missing:
        raise bad_request(
            f"表头缺少必填列：{'、'.join(missing)}；请下载示例模板对照填写。",
            "INVALID_IMPORT_FILE",
        )

    data_rows = table_rows[1:]
    data_numbers = row_numbers[1:]
    if not data_rows:
        raise bad_request("表格中没有可导入的目标数据（只有表头）", "INVALID_IMPORT_FILE")
    if len(data_rows) > MAX_ROWS:
        raise bad_request(f"单次导入目标数量过多（最多 {MAX_ROWS} 个）", "INVALID_IMPORT_FILE")

    targets: list[dict] = []
    for cells, row_no in zip(data_rows, data_numbers):
        item: dict = {}
        errors: list[str] = []
        for key, col_idx in sorted(mapping.items(), key=lambda kv: kv[1]):
            raw = cells[col_idx] if col_idx < len(cells) else None
            label = COLUMN_BY_KEY[key][1]
            if key in BOOL_KEYS:
                if _blank(raw):
                    if key == "vision_supported":
                        item[key] = None
                    continue
                try:
                    item[key] = _parse_bool(raw, label)
                except ValueError as exc:
                    errors.append(str(exc))
            elif key in JSON_KEYS:
                if _blank(raw):
                    continue
                try:
                    item[key] = _parse_json_obj(raw, label)
                except ValueError as exc:
                    errors.append(str(exc))
            elif key in NUMERIC_KEYS:
                if _blank(raw):
                    item[key] = None
                elif isinstance(raw, bool):
                    item[key] = raw
                elif isinstance(raw, (int, float)):
                    item[key] = raw
                else:
                    item[key] = _parse_number(str(raw).strip())
            else:
                text = _cell_text(raw).strip()
                if key == "provider" and not text:
                    continue
                item[key] = text
        if errors:
            item["_table_error"] = f"第 {row_no} 行：" + "；".join(errors)
        targets.append(item)
    return {"format_version": 1, "targets": targets}


def _parse_csv(raw: bytes) -> tuple[list[list], list[int]]:
    text = None
    for enc in ("utf-8-sig", "gb18030"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise bad_request("CSV 文件编码无法识别，请使用 UTF-8 或 GBK 编码。", "INVALID_IMPORT_FILE")
    reader = csv.reader(io.StringIO(text))
    table_rows: list[list] = []
    row_numbers: list[int] = []
    for idx, row in enumerate(reader, start=1):
        if not any(str(c or "").strip() for c in row):
            continue
        table_rows.append([_parse_number(c.strip()) if isinstance(c, str) and NUMBER_RE.fullmatch(c.strip()) else c for c in row])
        row_numbers.append(idx)
    if not table_rows:
        raise bad_request("表格中没有可导入的数据。", "INVALID_IMPORT_FILE")
    return table_rows, row_numbers


def _parse_xlsx(raw: bytes) -> tuple[list[list], list[int]]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile as exc:
        raise bad_request("文件不是有效的 .xlsx 工作簿，请用 Excel 打开后另存为 .xlsx 或 .csv。", "INVALID_IMPORT_FILE") from exc
    names = set(zf.namelist())
    if "xl/workbook.xml" not in names:
        raise bad_request("文件不是有效的 .xlsx 工作簿，请下载示例模板重新填写。", "INVALID_IMPORT_FILE")

    sheet_path = "xl/worksheets/sheet1.xml"
    try:
        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        sheet = next((el for el in wb.iter() if _local(el.tag) == "sheet"), None)
        rid = ""
        if sheet is not None:
            for k, v in sheet.attrib.items():
                if _local(k) == "id":
                    rid = v
                    break
        if rid and "xl/_rels/workbook.xml.rels" in names:
            rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            for rel in rels.iter():
                if _local(rel.tag) == "Relationship" and rel.attrib.get("Id") == rid:
                    target = str(rel.attrib.get("Target") or "").lstrip("/")
                    if target.startswith("xl/"):
                        sheet_path = target
                    elif target:
                        sheet_path = "xl/" + target
                    break
    except ET.ParseError as exc:
        raise bad_request("工作簿结构损坏，无法读取；请重新下载示例模板填写。", "INVALID_IMPORT_FILE") from exc
    if sheet_path not in names:
        raise bad_request("工作簿中缺少工作表，请重新下载示例模板填写。", "INVALID_IMPORT_FILE")

    shared: list[str] = []
    if "xl/sharedStrings.xml" in names:
        try:
            sst = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in sst.iter():
                if _local(si.tag) == "si":
                    shared.append("".join(t.text or "" for t in si.iter() if _local(t.tag) == "t"))
        except ET.ParseError:
            shared = []

    try:
        ws = ET.fromstring(zf.read(sheet_path))
    except ET.ParseError as exc:
        raise bad_request("工作表内容损坏，无法读取；请重新下载示例模板填写。", "INVALID_IMPORT_FILE") from exc

    table_rows: list[list] = []
    row_numbers: list[int] = []
    for row_el in ws.iter():
        if _local(row_el.tag) != "row":
            continue
        row_no = int(row_el.attrib.get("r") or (row_numbers[-1] + 1 if row_numbers else 1))
        cells_map: dict[int, object] = {}
        seq = 0
        for c in row_el:
            if _local(c.tag) != "c":
                continue
            ref = str(c.attrib.get("r") or "")
            col_idx = seq
            letters = re.match(r"[A-Za-z]+", ref)
            if letters:
                col_idx = 0
                for ch in letters.group(0).upper():
                    col_idx = col_idx * 26 + (ord(ch) - 64)
                col_idx -= 1
            seq = col_idx + 1
            ctype = c.attrib.get("t") or "n"
            v_el = next((ch for ch in c if _local(ch.tag) == "v"), None)
            v_text = (v_el.text or "") if v_el is not None else ""
            if ctype == "inlineStr":
                value = "".join(t.text or "" for t in c.iter() if _local(t.tag) == "t")
            elif ctype == "s":
                try:
                    value = shared[int(v_text)]
                except (ValueError, IndexError):
                    value = ""
            elif ctype == "b":
                value = v_text.strip().lower() in ("1", "true")
            elif ctype in ("str", "e"):
                value = v_text
            else:
                value = _parse_number(v_text.strip()) if v_text.strip() else None
            cells_map[col_idx] = value
        if not any(not _blank(v) for v in cells_map.values()):
            continue
        width = max(cells_map) + 1 if cells_map else 0
        table_rows.append([cells_map.get(i) for i in range(width)])
        row_numbers.append(row_no)

    if not table_rows:
        raise bad_request("表格中没有可导入的数据。", "INVALID_IMPORT_FILE")
    return table_rows, row_numbers


def parse_table(raw: bytes, filename: str = "") -> dict:
    """把上传的 .xlsx / .csv 解析为与 JSON 导入一致的载荷。"""
    if not raw:
        raise bad_request("上传的文件为空。", "INVALID_IMPORT_FILE")
    if len(raw) > MAX_BYTES:
        raise bad_request(f"文件过大（最多 {MAX_BYTES // 1024 // 1024} MB），请拆分后分批导入。", "INVALID_IMPORT_FILE")
    name = (filename or "").strip().lower()
    if name.endswith(".xls"):
        raise bad_request("暂不支持旧版 .xls，请在 Excel 中另存为 .xlsx 或 .csv 后重试。", "INVALID_IMPORT_FILE")
    if name.endswith(".xlsx"):
        rows, numbers = _parse_xlsx(raw)
    elif name.endswith(".csv"):
        rows, numbers = _parse_csv(raw)
    elif not name and raw[:2] == b"PK":
        rows, numbers = _parse_xlsx(raw)
    else:
        raise bad_request("仅支持 .xlsx 或 .csv 表格文件；请下载示例模板填写后导入。", "INVALID_IMPORT_FILE")
    return _rows_to_payload(rows, numbers)
