#!/usr/bin/env python3
"""Coletor de dados macroeconômicos do Brasil (stdlib puro).

Gera data/macro.json e data/macro.js com:
- Séries do Banco Central do Brasil (SGS)
- Expectativas de mercado (Boletim Focus / Olinda)
- Curva de juros DI1 futuro (B3)
- Calendário econômico Brasil e EUA (TradingView, com fallback IBGE)
"""

from __future__ import annotations

import concurrent.futures
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

STORAGE_DIR = Path(__file__).resolve().parent.parent / "data"
MACRO_JSON_PATH = STORAGE_DIR / "macro.json"
SEED_MACRO_JSON = MACRO_JSON_PATH

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = STORAGE_DIR
JSON_PATH = MACRO_JSON_PATH
JS_PATH = STORAGE_DIR / "macro.js"

BRT = timezone(timedelta(hours=-3))
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
DAILY_CODES = {1, 11, 12, 432, 4389, 21619}
USER_AGENT = "Mozilla/5.0 (compatible; MacroBrasilBot/1.0)"
TIMEOUT = 20

NOISE_SUBSTRINGS = (
    "allotted at high",
    "bid-to-cover",
    "total accepted",
    "mortgage points",
    "contract rate",
    "effective rate",
)

BR_EXACT_TITLES = {
    "inflation rate mom": "IPCA (m/m)",
    "inflation rate yoy": "IPCA (12 meses)",
    "ipca inflation rate mom s.a": "IPCA dessazonalizado (m/m)",
    "ipca inflation rate mom sa": "IPCA dessazonalizado (m/m)",
    "consumer price index": "Índice IPCA (número-índice)",
    "mid-month inflation rate mom": "IPCA-15 (m/m)",
    "mid-month inflation rate yoy": "IPCA-15 (12 meses)",
    "mid-month inflation rate": "IPCA-15",
    "ibc-br economic activity": "IBC-Br Atividade Econômica",
    "ibc-br economic activity mom": "IBC-Br Atividade Econômica (m/m)",
    "ibc-br economic activity yoy": "IBC-Br Atividade Econômica (a/a)",
    "igp-10 inflation mom": "IGP-10 (m/m)",
    "igp-m inflation mom": "IGP-M (m/m)",
    "igp-m inflation yoy": "IGP-M (12 meses)",
    "igp-m inflation": "IGP-M",
    "interest rate decision": "Decisão de Juros (Selic)",
    "focus market readout": "Boletim Focus",
    "formal job creation": "Criação de Empregos Formais (CAGED)",
}

COMMON_PHRASES: list[tuple[str, str]] = [
    ("ipca inflation rate", "IPCA"),
    ("mid-month inflation rate", "IPCA-15"),
    ("inflation rate", "Inflação ao Consumidor"),
    ("interest rate decision", "Decisão de Juros"),
    ("gdp growth rate", "PIB"),
    ("gdp annual growth rate", "PIB"),
    ("ibc-br economic activity", "IBC-Br Atividade Econômica"),
    ("igp-10 inflation", "IGP-10"),
    ("igp-m inflation", "IGP-M"),
    ("retail sales ex autos", "Vendas no Varejo ex-autos"),
    ("retail sales", "Vendas no Varejo"),
    ("industrial production", "Produção Industrial"),
    ("unemployment rate", "Taxa de Desemprego"),
    ("initial jobless claims", "Pedidos Iniciais por Seguro-Desemprego"),
    ("continuing jobless claims", "Pedidos Contínuos por Seguro-Desemprego"),
    ("jolts job openings", "Ofertas de Emprego JOLTS"),
    ("jolts job quits", "Pedidos de Demissão JOLTS"),
    ("average hourly earnings", "Ganho Médio por Hora"),
    ("fed beige book", "Livro Bege do Fed"),
    ("beige book", "Livro Bege do Fed"),
    ("non farm payrolls", "Payroll Não-Agrícola"),
    ("adp employment change weekly", "Emprego Privado ADP (semanal)"),
    ("adp employment change", "Emprego Privado ADP"),
    ("core ppi", "Núcleo do IPP"),
    ("ppi ex food energy and trade services", "Núcleo Amplo do IPP"),
    ("ppi", "IPP (Preços ao Produtor)"),
    ("core cpi", "Núcleo do IPC"),
    ("cpi", "IPC (Inflação ao Consumidor)"),
    ("core pce price index", "Núcleo do PCE"),
    ("core pce", "Núcleo do PCE"),
    ("pce price index", "Índice de Preços PCE"),
    ("housing starts", "Início de Construções"),
    ("building permits", "Permissões para Construção"),
    ("existing home sales", "Vendas de Casas Usadas"),
    ("pending home sales index", "Índice de Vendas Pendentes de Moradias"),
    ("pending home sales", "Vendas Pendentes de Moradias"),
    ("new home sales", "Vendas de Casas Novas"),
    ("michigan consumer sentiment", "Confiança do Consumidor Michigan"),
    ("nahb housing market index", "Índice do Mercado Imobiliário NAHB"),
    ("ny empire state manufacturing index", "Índice Industrial Empire State"),
    ("philadelphia fed manufacturing index", "Índice Industrial Fed Filadélfia"),
    ("eia crude oil stocks change", "Estoques de Petróleo (EIA)"),
    ("eia crude oil exports change", "Exportações de Petróleo (EIA)"),
    ("eia gasoline stocks change", "Estoques de Gasolina (EIA)"),
    ("api crude oil stock change", "Estoques de Petróleo (API)"),
    ("baker hughes oil rig count", "Sondas de Petróleo Baker Hughes"),
    ("baker hughes gas rig count", "Sondas de Gás Baker Hughes"),
    ("current account", "Transações Correntes"),
    ("foreign direct investment", "Investimento Direto no País"),
    ("foreign exchange flows", "Fluxo Cambial"),
    ("government revenues", "Arrecadação Federal"),
    ("primary budget surplus", "Resultado Primário"),
    ("budget balance", "Resultado Nominal do Governo"),
    ("nominal budget balance", "Resultado Nominal"),
    ("gross debt-to-gdp", "Dívida Bruta / PIB"),
    ("net debt-to-gdp", "Dívida Líquida / PIB"),
    ("trade balance", "Balança Comercial"),
    ("business inventories", "Estoques das Empresas"),
    ("export prices", "Preços de Exportação"),
    ("import prices", "Preços de Importação"),
    ("mba 30-year mortgage rate", "Juro Hipotecário 30 Anos (MBA)"),
    ("net long-term tic flows", "Fluxo Líquido de Capitais (TIC)"),
    ("consumer confidence", "Confiança do Consumidor"),
    ("consumer price index", "Índice de Preços ao Consumidor"),
]

SUFFIX_REPLACEMENTS: list[tuple[str, str]] = [
    (r"\bMoM\b", "(m/m)"),
    (r"\bYoY\b", "(a/a)"),
    (r"\bQoQ\b", "(t/t)"),
    (r"\bPrel\.?\b", "(prévia)"),
    (r"\bFinal\b", "(final)"),
    (r"\bs\.a\.?\b", "(dessaz.)"),
]

BR_HIGH_KEYWORDS = (
    "ipca",
    "inflation rate",
    "selic",
    "interest rate decision",
    "copom",
    "pib",
    "gdp",
    "ibc-br",
    "unemployment",
    "desemprego",
    "caged",
    "payroll",
    "formal job creation",
    "retail sales",
    "varejo",
    "industrial production",
    "produção industrial",
    "primary budget",
    "resultado primário",
    "government revenues",
    "arrecadação",
)

BR_MEDIUM_KEYWORDS = (
    "igp-m",
    "igp-10",
    "foreign exchange flows",
    "fluxo cambial",
    "current account",
    "transações correntes",
    "foreign direct investment",
    "trade balance",
    "balança comercial",
    "consumer price index",
)


def log_warn(msg: str) -> None:
    print(f"[warn] {msg}", file=sys.stderr)


def br_date(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def parse_br_date(s: str) -> date:
    day, month, year = map(int, s.split("/"))
    return date(year, month, day)


def months_ago(d: date, months: int) -> date:
    y, m = d.year, d.month - months
    while m <= 0:
        m += 12
        y -= 1
    return date(y, m, 1)


def years_ago(d: date, years: int, extra_days: int = 0) -> date:
    try:
        base = d.replace(year=d.year - years)
    except ValueError:
        base = date(d.year - years, 3, 1)
    return base + timedelta(days=extra_days)


def fetch_json(url: str, headers: dict[str, str] | None = None, tries: int = 2) -> Any:
    req_headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    last_err: Exception | None = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=req_headers)
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                if resp.status == 304:
                    raise urllib.error.HTTPError(url, 304, "Not Modified", resp.headers, None)
                raw = resp.read().decode("utf-8")
                return json.loads(raw)
        except Exception as exc:
            last_err = exc
            if attempt < tries - 1:
                time.sleep(0.8 * (attempt + 1))
    assert last_err is not None
    raise last_err


def fetch_sgs_series(name: str, code: int, start: date, today: date, filter_future: bool = False) -> list[list[Any]]:
    is_daily = code in DAILY_CODES
    min_daily = years_ago(today, 10, extra_days=2)
    eff_start = max(start, min_daily) if is_daily else start

    if is_daily and eff_start <= min_daily + timedelta(days=3):
        candidate_starts = [eff_start + timedelta(days=o) for o in (0, 1, 2, 3)]
        enforce_lower = False
    else:
        candidate_starts = [eff_start - timedelta(days=o) for o in (0, 1, 2, 3)]
        if is_daily:
            candidate_starts = [d for d in candidate_starts if d >= min_daily]
        enforce_lower = True

    last_err: Exception | None = None
    for s in candidate_starts:
        url = (
            f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados"
            f"?formato=json&dataInicial={br_date(s)}&dataFinal={br_date(today)}"
        )
        try:
            data = fetch_json(url, tries=2)
            if not isinstance(data, list):
                raise ValueError(f"resposta inesperada para SGS {code}")
            parsed: dict[date, tuple[str, float]] = {}
            for item in data:
                d_str = item.get("data")
                v_raw = item.get("valor")
                if not d_str or v_raw in (None, ""):
                    continue
                dt = parse_br_date(d_str)
                val = float(v_raw)
                if math.isnan(val) or math.isinf(val):
                    continue
                if enforce_lower and dt < eff_start:
                    continue
                if filter_future and dt > today:
                    continue
                parsed[dt] = (d_str, val)
            ordered = [[parsed[dt][0], parsed[dt][1]] for dt in sorted(parsed)]
            if ordered:
                return ordered
            raise ValueError(f"série SGS {code} retornou vazia")
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"SGS {name} ({code}): {last_err}")


def collect_sgs(today: date, prev_sgs: dict[str, Any]) -> tuple[dict[str, Any], int, int]:
    min_daily = years_ago(today, 10, extra_days=2)
    m120 = months_ago(today, 120)
    m26 = months_ago(today, 26)
    m22 = months_ago(today, 22)
    specs: dict[str, tuple[int, date, bool]] = {
        "ipca": (433, m120, False),
        "ipca15": (7478, m120, False),
        "igpm": (189, m120, False),
        "selic_ad": (11, min_daily, True),
        "cdi_ad": (12, min_daily, False),
        "selic": (432, m22, True),
        "cdi": (4389, m22, False),
        "ptax": (1, min_daily, False),
        "ipca12": (13522, m26, False),
        "meta": (13521, date(today.year - 2, 1, 1), False),
        "euro": (21619, months_ago(today, 3), False),
        "varejo": (1455, m26, False),
        "pib": (4380, m26, False),
        "ibc": (24364, m26, False),
        "divida": (4513, m26, False),
        "primario": (5793, m26, False),
    }
    result: dict[str, Any] = {}
    ok_count = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        future_map = {
            pool.submit(fetch_sgs_series, name, code, start, today, flt_future): name
            for name, (code, start, flt_future) in specs.items()
        }
        for fut in concurrent.futures.as_completed(future_map):
            name = future_map[fut]
            try:
                result[name] = fut.result()
                ok_count += 1
            except Exception as exc:
                log_warn(str(exc))
                if name in prev_sgs:
                    result[name] = prev_sgs[name]
    ordered = {name: result[name] for name in specs if name in result}
    return ordered, ok_count, len(specs)


def collect_focus(today: date, prev_focus: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    start = (today - timedelta(days=45)).isoformat()
    flt = (
        "(Indicador eq 'IPCA' or Indicador eq 'Selic' or Indicador eq 'PIB Total' or Indicador eq 'Câmbio')"
        f" and Data ge '{start}' and baseCalculo eq 0"
    )
    url = (
        "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais"
        "?$top=2000&$format=json&$orderby=Data%20desc"
        "&$select=Indicador,Data,DataReferencia,Mediana"
        f"&$filter={urllib.parse.quote(flt)}"
    )
    try:
        payload = fetch_json(url, tries=2)
        raw_rows = payload.get("value") if isinstance(payload, dict) else None
        if not isinstance(raw_rows, list) or not raw_rows:
            raise ValueError("resposta vazia do Focus")
        valid_years = {str(y) for y in range(today.year, today.year + 5)}
        rows = [
            {
                "Indicador": r["Indicador"],
                "Data": r["Data"],
                "DataReferencia": str(r["DataReferencia"]),
                "Mediana": r["Mediana"],
            }
            for r in raw_rows
            if str(r.get("DataReferencia")) in valid_years and r.get("Mediana") is not None
        ]
        rows.sort(key=lambda r: (r["Data"], r["Indicador"], r["DataReferencia"]), reverse=True)
        return {"rows": rows}, True
    except Exception as exc:
        log_warn(f"Focus: {exc}")
        return prev_focus, False


def easter_sunday(year: int) -> date:
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def anbima_holidays(start_year: int, end_year: int) -> set[date]:
    hols: set[date] = set()
    for year in range(start_year, end_year + 1):
        fixed = [(1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (12, 25)]
        if year >= 2024:
            fixed.append((11, 20))
        for m, d in fixed:
            hols.add(date(year, m, d))
        easter = easter_sunday(year)
        for delta in (-48, -47, -2, 60):
            hols.add(easter + timedelta(days=delta))
    return hols


def count_du(d0: date, d1: date, holidays: set[date]) -> int:
    if d1 <= d0:
        return 0
    du = 0
    cur = d0
    while cur < d1:
        if cur.weekday() < 5 and cur not in holidays:
            du += 1
        cur += timedelta(days=1)
    return du


def collect_di(today: date, prev_di: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    url = "https://cotacao.b3.com.br/mds/api/v1/DerivativeQuotation/DI1"
    try:
        payload = fetch_json(url, tries=2)
        scty = payload.get("Scty") if isinstance(payload, dict) else None
        if not isinstance(scty, list):
            raise ValueError("lista Scty ausente na resposta da B3")
        as_of = str(payload.get("Msg", {}).get("dtTm") or "")
        ref_date = today
        if len(as_of) >= 10:
            try:
                ref_date = date.fromisoformat(as_of[:10])
            except ValueError:
                ref_date = today

        holidays = anbima_holidays(ref_date.year, ref_date.year + 25)
        by_du: dict[int, list[Any]] = {}
        for item in scty:
            if item.get("mkt", {}).get("cd") != "FUT":
                continue
            summary = item.get("asset", {}).get("AsstSummry", {})
            quote = item.get("SctyQtn", {})
            mcode = summary.get("mtrtyCode")
            if not mcode:
                continue
            try:
                maturity = date.fromisoformat(str(mcode)[:10])
            except ValueError:
                continue
            du = count_du(ref_date, maturity, holidays)
            if du <= 0 or du in by_du:
                continue
            cur = quote.get("curPrc")
            prv = quote.get("prvsDayAdjstmntPric")
            rate = cur if cur is not None else prv
            if rate is None or rate <= 0:
                continue
            chg_bps = round((cur - prv) * 100.0, 1) if (cur is not None and prv is not None) else 0.0
            qty = int(summary.get("traddCtrctsQty") or 0)
            label = f"{MESES[maturity.month - 1]}/{str(maturity.year)[2:]}"
            symb = str(item.get("symb") or "")
            by_du[du] = [label, du, round(float(rate), 3), 0.0, chg_bps, qty, symb, maturity.isoformat()]

        vertices = [by_du[du] for du in sorted(by_du)]
        if not vertices:
            raise ValueError("nenhum vértice DI1 válido encontrado")

        for idx, row in enumerate(vertices):
            if idx == 0:
                row[3] = row[2]
            else:
                prev = vertices[idx - 1]
                du1, r1 = prev[1], prev[2] / 100.0
                du2, r2 = row[1], row[2] / 100.0
                f1 = (1.0 + r1) ** (du1 / 252.0)
                f2 = (1.0 + r2) ** (du2 / 252.0)
                fwd = ((f2 / f1) ** (252.0 / (du2 - du1)) - 1.0) * 100.0
                row[3] = round(fwd, 3)

        return {"asOf": as_of, "source": "B3", "vertices": vertices}, True
    except Exception as exc:
        log_warn(f"B3 DI1: {exc}")
        return prev_di, False


def translate_title(raw_title: str, country_code: str) -> str:
    clean = " ".join(raw_title.strip().split())
    lower = clean.lower()
    if country_code == "BR" and lower in BR_EXACT_TITLES:
        return BR_EXACT_TITLES[lower]

    translated = clean
    for eng, pt in COMMON_PHRASES:
        pattern = re.compile(r"\b" + re.escape(eng) + r"\b", flags=re.IGNORECASE)
        if pattern.search(translated):
            translated = pattern.sub(pt, translated, count=1)
            break

    for pat, repl in SUFFIX_REPLACEMENTS:
        translated = re.sub(pat, repl, translated, flags=re.IGNORECASE)

    return " ".join(translated.split())


def map_impact(raw_importance: Any, raw_title: str, translated_title: str, country_code: str) -> str:
    if raw_importance == 1:
        impact = "alto"
    elif raw_importance == 0:
        impact = "medio"
    else:
        impact = "baixo"

    if country_code == "BR":
        text = f"{raw_title} {translated_title}".lower()
        if any(k in text for k in BR_HIGH_KEYWORDS):
            return "alto"
        if impact == "baixo" and any(k in text for k in BR_MEDIUM_KEYWORDS):
            return "medio"
    return impact


def fmt_pt_number(val: float, decimals: int) -> str:
    formatted = f"{val:,.{decimals}f}"
    return formatted.replace(",", "_").replace(".", ",").replace("_", ".")


def format_cal_value(value: Any, unit: Any, scale: Any) -> str:
    if value is None or value == "":
        return "—"
    try:
        num = float(value)
    except (TypeError, ValueError):
        return str(value)
    if math.isnan(num) or math.isinf(num):
        return "—"

    scale_map = {"K": "mil", "M": "mi", "B": "bi", "T": "tri"}
    scale_txt = scale_map.get(str(scale).upper(), "") if scale else ""
    unit_str = str(unit).strip() if unit else ""

    if unit_str == "%":
        return f"{fmt_pt_number(num, 2)}%"

    if scale_txt:
        decimals = 0 if abs(num) >= 100 and float(num).is_integer() else (1 if abs(num) >= 10 else 2)
    else:
        decimals = 0 if float(num).is_integer() else 2

    num_txt = fmt_pt_number(num, decimals)
    if unit_str == "BRL":
        return f"R$ {num_txt}" + (f" {scale_txt}" if scale_txt else "")
    if unit_str == "$":
        return f"US$ {num_txt}" + (f" {scale_txt}" if scale_txt else "")
    if unit_str and unit_str != "cf":
        return f"{num_txt} {scale_txt} {unit_str}".replace("  ", " ").strip()
    return f"{num_txt} {scale_txt}".strip()


def collect_calendar_ibge(today: date, end_date: date) -> dict[str, Any]:
    url = (
        "https://servicodados.ibge.gov.br/api/v3/calendario/"
        f"?de={today.isoformat()}&ate={end_date.isoformat()}&qtd=40"
    )
    payload = fetch_json(url, tries=2)
    items = payload.get("items") if isinstance(payload, dict) else None
    if not isinstance(items, list):
        raise ValueError("resposta inválida do calendário IBGE")
    events: list[dict[str, str]] = []
    for item in items:
        raw_dt = str(item.get("data_divulgacao") or "")
        title = str(item.get("titulo") or item.get("nome_produto") or "").strip()
        if not raw_dt or not title:
            continue
        try:
            dt = datetime.strptime(raw_dt, "%d/%m/%Y %H:%M:%S")
        except ValueError:
            continue
        lower = title.lower()
        impact = "alto" if any(k in lower for k in ("ipca", "pib", "contas nacionais", "pnad", "comércio", "industrial", "serviços")) else "medio"
        events.append(
            {
                "date": dt.strftime("%Y-%m-%d"),
                "time": dt.strftime("%H:%M"),
                "country": "BRA",
                "title": title,
                "impact": impact,
                "prev": "—",
                "forecast": "—",
                "actual": "—",
            }
        )
    events.sort(key=lambda e: (e["date"], e["time"], e["title"]))
    return {"from": today.isoformat(), "to": end_date.isoformat(), "source": "IBGE", "events": events}


def collect_calendar(today: date, prev_cal: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    end_date = today + timedelta(days=7)
    url = (
        "https://economic-calendar.tradingview.com/events"
        f"?from={today.isoformat()}T00:00:00.000Z"
        f"&to={end_date.isoformat()}T23:59:59.000Z"
        "&countries=BR,US"
    )
    headers = {
        "Origin": "https://www.tradingview.com",
        "Referer": "https://www.tradingview.com/",
    }
    impact_rank = {"alto": 0, "medio": 1, "baixo": 2}
    try:
        payload = fetch_json(url, headers=headers, tries=2)
        raw_events = payload.get("result") if isinstance(payload, dict) else None
        if not isinstance(raw_events, list):
            raise ValueError("lista result ausente no calendário")

        events: list[dict[str, str]] = []
        seen: set[tuple[str, str, str, str]] = set()
        for ev in raw_events:
            country_raw = str(ev.get("country") or "").upper()
            if country_raw not in ("BR", "US"):
                continue
            raw_title = str(ev.get("title") or "").strip()
            if not raw_title:
                continue
            low_title = raw_title.lower()
            if country_raw == "US" and any(noise in low_title for noise in NOISE_SUBSTRINGS):
                continue
            raw_date = str(ev.get("date") or "")
            if not raw_date:
                continue
            try:
                dt_utc = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
            except ValueError:
                continue
            dt_brt = dt_utc.astimezone(BRT)
            ev_date = dt_brt.strftime("%Y-%m-%d")
            if ev_date < today.isoformat() or ev_date > end_date.isoformat():
                continue
            ev_time = dt_brt.strftime("%H:%M")
            country = "BRA" if country_raw == "BR" else "EUA"
            title = translate_title(raw_title, country_raw)
            dedup_key = (ev_date, ev_time, country, title.lower())
            if dedup_key in seen:
                continue
            seen.add(dedup_key)
            unit = ev.get("unit")
            scale = ev.get("scale")
            events.append(
                {
                    "date": ev_date,
                    "time": ev_time,
                    "country": country,
                    "title": title,
                    "impact": map_impact(ev.get("importance"), raw_title, title, country_raw),
                    "prev": format_cal_value(ev.get("previous"), unit, scale),
                    "forecast": format_cal_value(ev.get("forecast"), unit, scale),
                    "actual": format_cal_value(ev.get("actual"), unit, scale),
                }
            )

        events.sort(key=lambda e: (e["date"], e["time"], impact_rank.get(e["impact"], 9), e["country"], e["title"]))
        return {
            "from": today.isoformat(),
            "to": end_date.isoformat(),
            "source": "TradingView",
            "events": events,
        }, True
    except Exception as exc:
        log_warn(f"Calendário TradingView: {exc}; tentando fallback IBGE...")
        try:
            return collect_calendar_ibge(today, end_date), True
        except Exception as ibge_exc:
            log_warn(f"Calendário IBGE: {ibge_exc}")
            return prev_cal, False


def load_existing() -> dict[str, Any]:
    if not JSON_PATH.exists():
        return {}
    try:
        return json.loads(JSON_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        log_warn(f"Não foi possível ler {JSON_PATH}: {exc}")
        return {}


def canonical_payload(doc: dict[str, Any]) -> dict[str, Any]:
    di = doc.get("di") or {}
    di_norm = {k: v for k, v in di.items() if k != "asOf"} if isinstance(di, dict) else di
    return {
        "sgs": doc.get("sgs") or {},
        "focus": doc.get("focus") or {},
        "di": di_norm,
        "calendar": doc.get("calendar") or {},
    }


def main() -> int:
    now_utc = datetime.now(timezone.utc)
    today_brt = now_utc.astimezone(BRT).date()
    prev = load_existing()

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        f_sgs = pool.submit(collect_sgs, today_brt, prev.get("sgs") or {})
        f_focus = pool.submit(collect_focus, today_brt, prev.get("focus") or {})
        f_di = pool.submit(collect_di, today_brt, prev.get("di") or {})
        f_cal = pool.submit(collect_calendar, today_brt, prev.get("calendar") or {})

        sgs_data, sgs_ok, sgs_total = f_sgs.result()
        focus_data, focus_ok = f_focus.result()
        di_data, di_ok = f_di.result()
        cal_data, cal_ok = f_cal.result()

    if not any([sgs_ok > 0, focus_ok, di_ok, cal_ok]) and not prev:
        log_warn("Todas as fontes falharam e não há snapshot anterior.")
        return 1

    payload = {
        "updatedAt": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sgs": sgs_data,
        "focus": focus_data,
        "di": di_data,
        "calendar": cal_data,
    }

    if prev and JSON_PATH.exists() and JS_PATH.exists() and canonical_payload(payload) == canonical_payload(prev):
        print(
            f"Sem mudanças nos dados (sgs={len(sgs_data)}, focus={len(focus_data.get('rows', []))}, "
            f"di={len(di_data.get('vertices', []))}, cal={len(cal_data.get('events', []))})."
        )
        return 0

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    json_text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    js_text = "window.MACRO_SNAPSHOT = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    JSON_PATH.write_text(json_text, encoding="utf-8")
    JS_PATH.write_text(js_text, encoding="utf-8")

    print(
        f"Snapshot atualizado em {DATA_DIR}: sgs={len(sgs_data)} ({sgs_ok}/{sgs_total} ao vivo), "
        f"focus={len(focus_data.get('rows', []))} linhas, "
        f"di={len(di_data.get('vertices', []))} vértices, "
        f"cal={len(cal_data.get('events', []))} eventos."
    )
    return 0




def ensure_seed() -> None:
    """Copia macro.json inicial (somente leitura) caso storage/macro.json ainda não exista."""
    import shutil
    if JSON_PATH.exists():
        return
    if SEED_MACRO_JSON.exists():
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SEED_MACRO_JSON, JSON_PATH)


def refresh_macro() -> dict:
    """Executa coleta completa do MacroBrasil salvando em storage/macro.json."""
    rc = main()
    data = load_existing()
    return {
        "ok": rc == 0 and bool(data),
        "updatedAt": data.get("updatedAt"),
        "sgsCount": len(data.get("sgs") or {}),
        "focusRows": len((data.get("focus") or {}).get("rows") or []),
        "diVertices": len((data.get("di") or {}).get("vertices") or []),
        "calendarEvents": len((data.get("calendar") or {}).get("events") or []),
    }

if __name__ == "__main__":
    raise SystemExit(main())
