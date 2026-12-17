#!/usr/bin/env python3
"""Coletor de dados macroeconômicos do Brasil (stdlib puro).

Gera data/macro.json e data/macro.js usando exclusivamente:
- Sites governamentais: Banco Central do Brasil (BCB SGS & Olinda PTAX/Focus) e IBGE (SIDRA & Calendário)
- TradingView (https://www.tradingview.com/): Curva de juros DI1 futuro e Calendário Econômico
- Investing.com (https://www.investing.com/): Fallback cambial (USD/BRL, EUR/BRL) e Calendário Econômico
"""

from __future__ import annotations

import concurrent.futures
import html as html_lib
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

from .config import MACRO_JSON_PATH, SEED_MACRO_JSON, STORAGE_DIR

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = STORAGE_DIR
JSON_PATH = MACRO_JSON_PATH
JS_PATH = STORAGE_DIR / "macro.js"

BRT = timezone(timedelta(hours=-3))
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
DAILY_CODES = {1, 11, 12, 432, 4389, 21619}
USER_AGENT = "Mozilla/5.0 (compatible; VisaoMacroBot/1.0)"
BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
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


def fetch_investing_historical(pair_id: int, start_date: date, end_date: date) -> dict[date, float]:
    """Busca série histórica diária diretamente da API pública do Investing.com."""
    url = (
        f"https://api.investing.com/api/financialdata/historical/{pair_id}"
        f"?start-date={start_date.isoformat()}&end-date={end_date.isoformat()}"
        "&time-frame=Daily&add-missing-rows=false"
    )
    headers = {
        "User-Agent": BROWSER_UA,
        "Accept": "application/json",
        "domain-id": "www",
        "Origin": "https://www.investing.com",
        "Referer": "https://www.investing.com/",
    }
    payload = fetch_json(url, headers=headers, tries=2)
    rows = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(rows, list) or not rows:
        raise ValueError(f"resposta vazia do Investing.com para pair_id={pair_id}")
    by_date: dict[date, float] = {}
    for row in rows:
        ts_raw = str(row.get("rowDateTimestamp") or "")
        dt: date | None = None
        if len(ts_raw) >= 10:
            try:
                dt = date.fromisoformat(ts_raw[:10])
            except ValueError:
                dt = None
        if dt is None:
            rd = str(row.get("rowDate") or "").strip()
            if rd:
                try:
                    dt = datetime.strptime(rd, "%b %d, %Y").date()
                except ValueError:
                    dt = None
        raw_val = str(row.get("last_close") or "").replace(",", "").strip()
        if dt is None or not raw_val:
            continue
        try:
            val = float(raw_val)
        except ValueError:
            continue
        if not (math.isnan(val) or math.isinf(val)):
            by_date[dt] = val
    return by_date


def fetch_tradingview_scan(tickers: list[str], columns: list[str]) -> list[dict[str, Any]]:
    """Consulta cotações oficiais via scanner.tradingview.com."""
    body = json.dumps({"symbols": {"tickers": tickers}, "columns": columns}).encode("utf-8")
    headers = {
        "User-Agent": BROWSER_UA,
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Origin": "https://www.tradingview.com",
        "Referer": "https://www.tradingview.com/",
    }
    last_err: Exception | None = None
    for attempt in range(2):
        try:
            req = urllib.request.Request(
                "https://scanner.tradingview.com/global/scan",
                data=body,
                headers=headers,
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                return payload.get("data") if isinstance(payload, dict) and isinstance(payload.get("data"), list) else []
        except Exception as exc:
            last_err = exc
            if attempt == 0:
                time.sleep(0.8)
    assert last_err is not None
    raise last_err


def _fetch_ibge_sidra_inflation(today: date) -> dict[str, list[list[Any]]]:
    """Fallback governamental direto do IBGE SIDRA (apisidra.ibge.gov.br) para IPCA e IPCA-15."""
    out: dict[str, list[list[Any]]] = {}
    m26 = months_ago(today, 26)
    try:
        rows = fetch_json("https://apisidra.ibge.gov.br/values/t/1737/n1/all/v/63,2265/p/last%20120?formato=json", tries=2)
        ipca_m: dict[date, float] = {}
        ipca_12: dict[date, float] = {}
        for r in rows[1:] if isinstance(rows, list) else []:
            var_c = str(r.get("D2C") or "")
            per = str(r.get("D3C") or "")
            val_s = str(r.get("V") or "").strip()
            if len(per) != 6 or not val_s or val_s in ("...", "-", "X"):
                continue
            try:
                dt = date(int(per[:4]), int(per[4:6]), 1)
                val = float(val_s)
            except ValueError:
                continue
            if var_c == "63":
                ipca_m[dt] = val
            elif var_c == "2265" and dt >= m26:
                ipca_12[dt] = val
        if ipca_m:
            out["ipca"] = [[br_date(d), ipca_m[d]] for d in sorted(ipca_m)]
        if ipca_12:
            out["ipca12"] = [[br_date(d), ipca_12[d]] for d in sorted(ipca_12)]
    except Exception as exc:
        log_warn(f"IBGE SIDRA IPCA: {exc}")

    try:
        rows = fetch_json("https://apisidra.ibge.gov.br/values/t/3065/n1/all/v/355/p/last%20120?formato=json", tries=2)
        ipca15_m: dict[date, float] = {}
        for r in rows[1:] if isinstance(rows, list) else []:
            per = str(r.get("D3C") or "")
            val_s = str(r.get("V") or "").strip()
            if len(per) != 6 or not val_s or val_s in ("...", "-", "X"):
                continue
            try:
                dt = date(int(per[:4]), int(per[4:6]), 1)
                ipca15_m[dt] = float(val_s)
            except ValueError:
                continue
        if ipca15_m:
            out["ipca15"] = [[br_date(d), ipca15_m[d]] for d in sorted(ipca15_m)]
    except Exception as exc:
        log_warn(f"IBGE SIDRA IPCA-15: {exc}")
    return out


def _fetch_bcb_olinda_ptax(today: date, currency: str, start: date, prev_pts: list[list[Any]] | None = None) -> list[list[Any]]:
    """Fallback governamental oficial via BCB Olinda PTAX (olinda.bcb.gov.br), com backup Investing.com."""
    by_date: dict[date, float] = {}
    for pair in prev_pts or []:
        try:
            dt = parse_br_date(pair[0])
            if dt >= start:
                by_date[dt] = float(pair[1])
        except Exception:
            continue

    eff_start = max(start, today - timedelta(days=90)) if len(by_date) >= 40 else start
    d_ini = eff_start.strftime("%m-%d-%Y")
    d_fim = today.strftime("%m-%d-%Y")
    try:
        if currency == "USD":
            url = (
                "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/"
                f"CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)"
                f"?@dataInicial='{d_ini}'&@dataFinalCotacao='{d_fim}'&$top=10000&$format=json"
            )
        else:
            url = (
                "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/"
                f"CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)"
                f"?@moeda='{currency}'&@dataInicial='{d_ini}'&@dataFinalCotacao='{d_fim}'"
                "&$top=500&$filter=tipoBoletim%20eq%20'Fechamento'&$format=json"
            )
        payload = fetch_json(url, tries=2)
        for item in payload.get("value") or []:
            raw_dt = str(item.get("dataHoraCotacao") or "")[:10]
            val = item.get("cotacaoVenda")
            if not raw_dt or val is None:
                continue
            try:
                dt = date.fromisoformat(raw_dt)
                by_date[dt] = round(float(val), 4)
            except ValueError:
                continue
    except Exception as exc:
        log_warn(f"BCB Olinda PTAX {currency}: {exc}")
        try:
            pair_id = 2103 if currency == "USD" else 1617
            inv_map = fetch_investing_historical(pair_id, eff_start, today)
            for dt, val in inv_map.items():
                if dt >= start:
                    by_date[dt] = round(val, 4)
        except Exception as inv_exc:
            log_warn(f"Investing FX {currency}: {inv_exc}")

    return [[br_date(dt), by_date[dt]] for dt in sorted(by_date) if dt >= start]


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
    failed_names: set[str] = set()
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
                failed_names.add(name)

    # Fallbacks oficiais governamentais (IBGE SIDRA e BCB Olinda PTAX) + Investing.com FX
    if failed_names & {"ipca", "ipca12", "ipca15"}:
        ibge_map = _fetch_ibge_sidra_inflation(today)
        for k in ("ipca", "ipca12", "ipca15"):
            if k in failed_names and ibge_map.get(k):
                result[k] = ibge_map[k]
                failed_names.discard(k)
                ok_count += 1

    if "ptax" in failed_names:
        pts = _fetch_bcb_olinda_ptax(today, "USD", min_daily, prev_sgs.get("ptax"))
        if pts:
            result["ptax"] = pts
            failed_names.discard("ptax")
            ok_count += 1

    if "euro" in failed_names:
        pts = _fetch_bcb_olinda_ptax(today, "EUR", months_ago(today, 3), prev_sgs.get("euro"))
        if pts:
            result["euro"] = pts
            failed_names.discard("euro")
            ok_count += 1

    for name in failed_names:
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


def _finalize_di_vertices(by_du: dict[int, list[Any]]) -> list[list[Any]]:
    vertices = [by_du[du] for du in sorted(by_du)]
    for idx, row in enumerate(vertices):
        if idx == 0:
            row[3] = row[2]
        else:
            prev = vertices[idx - 1]
            du1, r1 = prev[1], prev[2] / 100.0
            du2, r2 = row[1], row[2] / 100.0
            if du2 <= du1:
                row[3] = row[2]
                continue
            f1 = (1.0 + r1) ** (du1 / 252.0)
            f2 = (1.0 + r2) ** (du2 / 252.0)
            fwd = ((f2 / f1) ** (252.0 / (du2 - du1)) - 1.0) * 100.0
            row[3] = round(fwd, 3)
    return vertices


def _collect_di_b3(today: date, holidays: set[date]) -> tuple[dict[str, Any], bool]:
    url = "https://cotacao.b3.com.br/mds/api/v1/DerivativeQuotation/DI1"
    data = fetch_json(url, headers={"User-Agent": BROWSER_UA, "Accept": "application/json"}, tries=2)
    scty = data.get("Scty") if isinstance(data, dict) else None
    if not isinstance(scty, list) or not scty:
        raise ValueError("lista vazia de contratos DI1 na B3")

    by_du: dict[int, list[Any]] = {}
    for item in scty:
        if not isinstance(item, dict):
            continue
        symb = str(item.get("symb") or "")
        qtn = item.get("SctyQtn") or {}
        summ = (item.get("asset") or {}).get("AsstSummry") or {}
        mtrty = str(summ.get("mtrtyCode") or "")[:10]
        if not mtrty:
            continue
        try:
            maturity = date.fromisoformat(mtrty)
        except ValueError:
            continue
        rate_raw = qtn.get("curPrc")
        prev_raw = qtn.get("prvsDayAdjstmntPric")
        if rate_raw is None:
            rate_raw = prev_raw
        if rate_raw is None:
            continue
        try:
            rate = float(rate_raw)
        except (TypeError, ValueError):
            continue
        if rate <= 0:
            continue
        du = count_du(today, maturity, holidays)
        if du <= 0:
            continue
        qty = int(summ.get("traddCtrctsQty") or 0)
        if du in by_du and qty <= by_du[du][5]:
            continue
        chg_bps = 0.0
        if prev_raw is not None:
            try:
                chg_bps = round((rate - float(prev_raw)) * 100.0, 1)
            except (TypeError, ValueError):
                chg_bps = 0.0
        label = f"{MESES[maturity.month - 1]}/{str(maturity.year)[2:]}"
        by_du[du] = [label, du, round(rate, 3), 0.0, chg_bps, qty, symb, maturity.isoformat()]

    vertices = _finalize_di_vertices(by_du)
    if not vertices:
        raise ValueError("nenhum vertice DI1 valido retornado pela B3")
    as_of = datetime.now(BRT).strftime("%Y-%m-%d %H:%M:%S")
    return {"asOf": as_of, "source": "B3 (cotacao.b3.com.br)", "vertices": vertices}, True


def collect_di(today: date, prev_di: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Coleta curva de juros DI1 futuro via B3 oficial (primaria) com fallback TradingView."""
    holidays = anbima_holidays(today.year, today.year + 25)
    try:
        return _collect_di_b3(today, holidays)
    except Exception as exc:
        log_warn(f"B3 DI1: {exc}")

    all_months = ("F", "G", "H", "J", "K", "M", "N", "Q", "U", "V", "X", "Z")
    qtr_months = ("F", "J", "N", "V")
    tickers: list[str] = []
    for yr in range(today.year, today.year + 15):
        codes = all_months if yr < today.year + 4 else qtr_months
        for mc in codes:
            tickers.append(f"BMFBOVESPA:DI1{mc}{yr}")

    try:
        items = fetch_tradingview_scan(
            tickers,
            ["name", "close", "change", "change_abs", "volume", "expiration"],
        )
        if not items:
            raise ValueError("lista vazia de contratos DI1 no TradingView")

        by_du: dict[int, list[Any]] = {}
        for item in items:
            d = item.get("d")
            if not isinstance(d, list) or len(d) < 6:
                continue
            symb = str(d[0] or "")
            rate_raw = d[1]
            chg_abs = d[3]
            vol_raw = d[4]
            exp_raw = d[5]
            if rate_raw is None or exp_raw is None:
                continue
            try:
                rate = float(rate_raw)
                exp_int = int(exp_raw)
                maturity = date(exp_int // 10000, (exp_int // 100) % 100, exp_int % 100)
            except (TypeError, ValueError):
                continue
            if rate <= 0:
                continue
            du = count_du(today, maturity, holidays)
            if du <= 0 or du in by_du:
                continue
            chg_bps = round(float(chg_abs) * 100.0, 1) if chg_abs is not None else 0.0
            qty = int(vol_raw or 0)
            label = f"{MESES[maturity.month - 1]}/{str(maturity.year)[2:]}"
            by_du[du] = [label, du, round(rate, 3), 0.0, chg_bps, qty, symb, maturity.isoformat()]

        vertices = _finalize_di_vertices(by_du)
        if not vertices:
            raise ValueError("nenhum vertice DI1 valido retornado pelo TradingView")

        as_of = datetime.now(BRT).strftime("%Y-%m-%d %H:%M:%S")
        return {"asOf": as_of, "source": "TradingView", "vertices": vertices}, True
    except Exception as exc:
        log_warn(f"TradingView DI1: {exc}")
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
    return {"from": start_date.isoformat(), "to": end_date.isoformat(), "source": "IBGE", "events": events}


def _clean_cal_cell(fragment: str) -> str:
    txt = html_lib.unescape(re.sub(r"<[^>]+>", " ", fragment or "")).replace("\xa0", " ").strip()
    return " ".join(txt.split()) or "—"


def collect_calendar_investing(
    today: date,
    end_date: date,
    countries: tuple[str, ...] = ("BR", "US"),
) -> list[dict[str, str]]:
    """Coleta calendário econômico em horário de Brasília diretamente do Investing.com."""
    cid_map = {"BR": "32", "US": "5"}
    form_pairs: list[tuple[str, str]] = [("country[]", cid_map[c]) for c in countries if c in cid_map]
    form_pairs.extend(
        [
            ("dateFrom", today.isoformat()),
            ("dateTo", end_date.isoformat()),
            ("timeZone", "12"),
            ("timeFilter", "timeOnly"),
            ("limit_from", "0"),
        ]
    )
    body = urllib.parse.urlencode(form_pairs).encode("utf-8")
    req = urllib.request.Request(
        "https://www.investing.com/economic-calendar/Service/getCalendarFilteredData",
        data=body,
        headers={
            "User-Agent": BROWSER_UA,
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Requested-With": "XMLHttpRequest",
            "Origin": "https://www.investing.com",
            "Referer": "https://www.investing.com/economic-calendar/",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    html_data = str(payload.get("data") or "")
    if not html_data:
        raise ValueError("resposta vazia do calendário Investing.com")

    impact_rank = {"alto": 0, "medio": 1, "baixo": 2}
    events: list[dict[str, str]] = []
    seen: set[tuple[str, str, str, str]] = set()
    for tr in re.findall(r'<tr\b[^>]*id="eventRowId_[^>]*>.*?</tr>', html_data, flags=re.S | re.I):
        m_dt = re.search(r'data-event-datetime="(\d{4})/(\d{2})/(\d{2})\s+(\d{2}:\d{2})', tr)
        if not m_dt:
            continue
        ev_date = f"{m_dt.group(1)}-{m_dt.group(2)}-{m_dt.group(3)}"
        ev_time = m_dt.group(4)
        if ev_date < start_date.isoformat() or ev_date > end_date.isoformat():
            continue
        if "ceFlags Brazil" in tr:
            country_raw, country = "BR", "BRA"
        elif "ceFlags United_States" in tr:
            country_raw, country = "US", "EUA"
        else:
            continue
        if country_raw not in countries:
            continue

        m_name = re.search(r'data-name\s*=\s*"([^"]+)"', tr)
        if m_name:
            raw_title = html_lib.unescape(m_name.group(1)).strip()
        else:
            m_ev = re.search(r'<td[^>]*class="[^"]*\bevent\b[^"]*"[^>]*>(.*?)</td>', tr, flags=re.S | re.I)
            raw_title = _clean_cal_cell(m_ev.group(1)) if m_ev else ""
        if not raw_title or raw_title == "—":
            continue
        if country_raw == "US" and any(noise in raw_title.lower() for noise in NOISE_SUBSTRINGS):
            continue

        if 'data-img_key="bull3"' in tr:
            raw_imp = 1
        elif 'data-img_key="bull2"' in tr:
            raw_imp = 0
        else:
            raw_imp = -1

        title = translate_title(raw_title, country_raw)
        dedup_key = (ev_date, ev_time, country, title.lower())
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        m_act = re.search(r'id="eventActual_\d+"[^>]*>(.*?)</td>', tr, flags=re.S | re.I)
        m_for = re.search(r'id="eventForecast_\d+"[^>]*>(.*?)</td>', tr, flags=re.S | re.I)
        m_prv = re.search(r'id="eventPrevious_\d+"[^>]*>(.*?)</td>', tr, flags=re.S | re.I)
        events.append(
            {
                "date": ev_date,
                "time": ev_time,
                "country": country,
                "title": title,
                "impact": map_impact(raw_imp, raw_title, title, country_raw),
                "prev": _clean_cal_cell(m_prv.group(1)) if m_prv else "—",
                "forecast": _clean_cal_cell(m_for.group(1)) if m_for else "—",
                "actual": _clean_cal_cell(m_act.group(1)) if m_act else "—",
            }
        )

    events.sort(key=lambda e: (e["date"], e["time"], impact_rank.get(e["impact"], 9), e["country"], e["title"]))
    return events


def collect_calendar(today: date, prev_cal: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    start_date = today - timedelta(days=3)
    end_date = today + timedelta(days=7)
    url = (
        "https://economic-calendar.tradingview.com/events"
        f"?from={start_date.isoformat()}T00:00:00.000Z"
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
        log_warn(f"Calendário TradingView: {exc}; tentando fallback Investing.com...")
        try:
            inv_events = collect_calendar_investing(today, end_date, ("BR", "US"))
            if inv_events:
                return {
                    "from": today.isoformat(),
                    "to": end_date.isoformat(),
                    "source": "Investing.com",
                    "events": inv_events,
                }, True
            raise ValueError("nenhum evento retornado pelo Investing.com")
        except Exception as inv_exc:
            log_warn(f"Calendário Investing.com: {inv_exc}; tentando fallback IBGE...")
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



# === INICIO INVESTING_CALENDAR ===
import datetime
import html as _html
import json
import re
import ssl
import urllib.parse
import urllib.request
from typing import Any

BRT = datetime.timezone(datetime.timedelta(hours=-3))

COUNTRY_NORM = {
    "BR": "BR (BRL)", "BRA": "BR (BRL)", "BRL": "BR (BRL)",
    "US": "US (USD)", "USA": "US (USD)", "EUA": "US (USD)", "USD": "US (USD)",
    "EU": "EZ (EUR)", "EMU": "EZ (EUR)", "EZ": "EZ (EUR)", "EUR": "EZ (EUR)",
    "DE": "EZ (EUR)", "FR": "EZ (EUR)", "IT": "EZ (EUR)", "ES": "EZ (EUR)",
    "GB": "UK (GBP)", "UK": "UK (GBP)", "GBP": "UK (GBP)",
    "JP": "JP (JPY)", "JPN": "JP (JPY)", "JPY": "JP (JPY)",
    "CN": "CN (CNY)", "CHN": "CN (CNY)", "CNY": "CN (CNY)",
    "AU": "AU (AUD)", "AUD": "AU (AUD)",
    "CH": "CH (CHF)", "CHF": "CH (CHF)",
    "CA": "CA (CAD)", "CAD": "CA (CAD)",
}

EURO_SUBCOUNTRY_PT = {
    "DE": "Alemanha",
    "FR": "Fran\u00e7a",
    "IT": "It\u00e1lia",
    "ES": "Espanha",
    "Germany": "Alemanha",
    "Alemanha": "Alemanha",
    "France": "Fran\u00e7a",
    "Fran\u00e7a": "Fran\u00e7a",
    "Italy": "It\u00e1lia",
    "It\u00e1lia": "It\u00e1lia",
    "Spain": "Espanha",
    "Espanha": "Espanha",
}

TV_PTBR_MAP = [
    ("retail sales ex autos", "N\u00facleo de Vendas no Varejo"),
    ("core retail sales", "N\u00facleo de Vendas no Varejo"),
    ("retail sales", "Vendas no Varejo"),
    ("core inflation rate", "N\u00facleo da Infla\u00e7\u00e3o (IPC)"),
    ("inflation rate", "Taxa de Infla\u00e7\u00e3o (IPC)"),
    ("consumer price index", "IPC"),
    ("services inflation", "Infla\u00e7\u00e3o de Servi\u00e7os"),
    ("industrial production", "Produ\u00e7\u00e3o Industrial"),
    ("manufacturing pmi", "PMI Industrial"),
    ("services pmi", "PMI do Setor de Servi\u00e7os"),
    ("composite pmi", "PMI Composto"),
    ("s&p global", ""),
    ("flash", "(Pr\u00e9via)"),
    ("business inventories", "Estoques Empresariais"),
    ("nahb housing market index", "\u00cdndice Imobili\u00e1rio NAHB"),
    ("eia crude oil stocks change", "Estoques de Petr\u00f3leo Bruto EIA"),
    ("eia gasoline stocks change", "Estoques de Gasolina EIA"),
    ("initial jobless claims", "Pedidos Iniciais de Seguro-Desemprego"),
    ("continuing jobless claims", "Pedidos Cont\u00ednuos de Seguro-Desemprego"),
    ("unemployment rate", "Taxa de Desemprego"),
    ("non farm payrolls", "Payroll (Cria\u00e7\u00e3o de Vagas)"),
    ("balance of trade", "Balan\u00e7a Comercial"),
    ("current account", "Transa\u00e7\u00f5es Correntes"),
    ("foreign direct investment", "Investimento Direto no Pa\u00eds (IDP)"),
    ("foreign exchange flows", "Fluxo Cambial Estrangeiro"),
    ("igp-10 inflation", "Infla\u00e7\u00e3o IGP-10"),
    ("building permits", "Alvar\u00e1s de Constru\u00e7\u00e3o"),
    ("housing starts", "In\u00edcio de Constru\u00e7\u00f5es"),
    ("existing home sales", "Vendas de Casas Usadas"),
    ("new home sales", "Vendas de Casas Novas"),
    ("philadelphia fed manufacturing index", "\u00cdndice Industrial Fed Filad\u00e9lfia"),
    ("fed interest rate decision", "Decis\u00e3o de Juros do Fed (FOMC)"),
    ("ecb interest rate decision", "Decis\u00e3o de Juros do BCE"),
    ("boe interest rate decision", "Decis\u00e3o de Juros do BoE"),
    ("boj interest rate decision", "Decis\u00e3o de Juros do BoJ"),
    ("gdp growth rate", "PIB"),
]

NOISE_RE = re.compile(
    r"(mba\s+\d|mortgage|ethanol|distillate|heating oil|cushing|natural gas|"
    r"bill auction|bond auction|note auction|tips auction|ltro|tltro|"
    r"redbook|api weekly|baker hughes|cftc|coincident index|leading economic|"
    r"tertiary industry|rpix|capacity utilization|s\.a\b)",
    re.I,
)


def parse_num(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s in ("-", "--", "\u2014", "N/A", "Pendente", "Aguardando"):
        return None
    for tok in ("%", "R$", "US$", "$", "\u20ac", "\u00a3", "\u00a5"):
        s = s.replace(tok, "")
    s = s.strip()
    mult = 1.0
    if s.endswith(("B", "b")):
        mult = 1e9
        s = s[:-1]
    elif s.endswith(("M", "m")):
        mult = 1e6
        s = s[:-1]
    elif s.endswith(("K", "k")):
        mult = 1e3
        s = s[:-1]
    s = s.strip().replace(" ", "")
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    m = re.search(r"[-+]?\d+(?:\.\d+)?", s)
    if not m:
        return None
    return float(m.group(0)) * mult


def fmt_br_num(val: Any, unit: str = "", potency: str = "") -> str:
    if val is None or val == "":
        return ""
    try:
        f = float(val)
    except Exception:
        return str(val).strip()
    if abs(f - round(f)) < 1e-9 and unit != "%" and potency in ("", "ZERO", None):
        num_s = str(int(round(f)))
    elif abs(f * 10 - round(f * 10)) < 1e-6:
        num_s = f"{f:.1f}".replace(".", ",")
    else:
        num_s = f"{f:.2f}".rstrip("0").rstrip(".").replace(".", ",")
        if "," not in num_s and unit == "%":
            num_s = f"{f:.1f}".replace(".", ",")
    pot = "" if potency in (None, "", "ZERO") else str(potency).strip()
    u = "" if unit is None else str(unit).strip()
    if u == "%":
        return f"{num_s}{pot}%"
    if u in ("$", "\u20ac", "\u00a3", "\u00a5", "R$"):
        return f"{num_s}{pot}"
    return f"{num_s}{pot}{u}"


def normalize_ptbr_title(raw: str, subcountry: str = "") -> str:
    s = _html.unescape(str(raw or "")).strip()
    s = re.sub(r"\s+", " ", s)
    repls = [
        ("Vendas a Retalho", "Vendas no Varejo"),
        ("Pre\u00e7o a Retalho", "Pre\u00e7os no Varejo"),
        ("\u00cdndice de Pre\u00e7o ao Consumidor", "IPC"),
        ("\u00cdndice Nacional de Pre\u00e7os ao Consumidor", "IPC Nacional"),
        ("\u00cdndice Nuclear de Pre\u00e7o ao Consumidor", "N\u00facleo do IPC"),
        ("Output nuclear PPI", "N\u00facleo do IPP"),
        ("\u00cdndice de Pre\u00e7o ao Produtor", "IPP"),
        ("IGC Industrial Markit", "PMI Industrial"),
        ("Comp\u00f3sito IGC de Markit", "PMI Composto"),
        ("Composto PMI Markit", "PMI Composto"),
        ("Relat\u00f3rios Compostos mensais do PMI", "PMI Composto"),
        ("PMI de Manufatura S&P Global", "PMI Industrial"),
        ("PMI de Servi\u00e7os S&P Global", "PMI do Setor de Servi\u00e7os"),
        ("PMI de Servi\u00e7os Markit", "PMI do Setor de Servi\u00e7os"),
        ("PMI Industrial Markit", "PMI Industrial"),
        ("PMI Composto S&P Global", "PMI Composto"),
        ("(em rela\u00e7\u00e3o ao m\u00eas anterior)", "(Mensal)"),
        ("(em rela\u00e7\u00e3o ao ano anterior)", "(Anual)"),
        ("(Ano a Ano)", "(Anual)"),
        ("(YoY)", "(Anual)"),
        ("(MoM)", "(Mensal)"),
        ("(QoQ)", "(Trimestral)"),
        ("n.s.a.", ""),
    ]
    for old, new in repls:
        s = re.sub(re.escape(old), new, s, flags=re.I)
    low = s.lower()
    for en, pt in TV_PTBR_MAP:
        if en in low:
            s = re.sub(re.escape(en), pt, s, flags=re.I)
            low = s.lower()
    s = re.sub(r"\bMoM\b", "(Mensal)", s)
    s = re.sub(r"\bYoY\b", "(Anual)", s)
    s = re.sub(r"\bQoQ\b", "(Trimestral)", s)
    s = re.sub(r"\bNSA\b", "", s)
    s = re.sub(r"\s{2,}", " ", s).strip(" -")
    if subcountry and subcountry.lower() not in s.lower():
        s = f"{s} ({subcountry})"
    return s


def indicator_family(title: str) -> str:
    t = normalize_ptbr_title(title).lower()
    if "pmi" in t:
        if "servi" in t:
            return "pmi_serv"
        if "industr" in t or "manuf" in t:
            return "pmi_ind"
        if "comp" in t:
            return "pmi_comp"
    if "varejo" in t or "retail" in t:
        if "n\u00facleo" in t or "exceto" in t or "ex " in t:
            return "retail_core"
        if "controle" in t:
            return "retail_ctrl"
        return "retail_head"
    if "ipc" in t or "infla" in t or "cpi" in t:
        is_core = "n\u00facleo" in t or "excl" in t or "core" in t
        is_mom = "mensal" in t
        return f"cpi_{'core' if is_core else 'head'}_{'m' if is_mom else 'y'}"
    if "produ\u00e7\u00e3o industrial" in t:
        return "ind_prod"
    if "petr\u00f3leo" in t or "crude" in t:
        return "eia_crude"
    if "nahb" in t:
        return "nahb"
    if "estoques empresariais" in t or "business inventories" in t:
        return "bus_inv"
    if "seguro-desemprego" in t or "jobless" in t:
        return "claims_cont" if "cont\u00edn" in t else "claims_init"
    if "desemprego" in t:
        return "unemp"
    if "balan\u00e7a comercial" in t:
        return "trade_bal"
    return re.sub(r"[^a-z0-9]+", "", t)[:24]


def compute_wdo_result(
    country: str,
    title: str,
    actual: str,
    forecast: str,
    prev: str = "",
    economy_signal: str = "",
) -> dict[str, str]:
    act_s = (actual or "").strip()
    fc_s = (forecast or "").strip()
    if not act_s or act_s in ("-", "--", "\u2014", "Pendente", "Aguardando"):
        return {
            "wdoPillTxt": "\u25f7 Aguardando",
            "wdoPillCls": "wdo-pend",
            "actualTone": "pend",
            "wdoReason": "Aguardando divulga\u00e7\u00e3o oficial do indicador",
        }

    act_n = parse_num(act_s)
    fc_n = parse_num(fc_s)
    t_low = (title or "").lower()
    c_up = (country or "").upper()

    is_unemp_or_claims = any(
        k in t_low
        for k in (
            "desemprego",
            "unemployment",
            "seguro-desemprego",
            "jobless",
            "pedidos iniciais",
            "pedidos cont\u00ednuos",
        )
    )
    is_crude_stocks = (
        any(k in t_low for k in ("petr\u00f3leo", "crude oil", "eia"))
        and any(k in t_low for k in ("estoque", "stocks", "inventories"))
    )
    is_br_inflation = ("BR" in c_up) and any(
        k in t_low for k in ("ipca", "igp-m", "igp-10", "igp-di", "inpc", "ipc-fipe")
    )

    if act_n is None or fc_n is None:
        return {
            "wdoPillTxt": "\u2194 Neutro WDO",
            "wdoPillCls": "wdo-neutro",
            "actualTone": "flat",
            "wdoReason": "Divulgado sem consenso num\u00e9rico de refer\u00eancia",
        }

    diff = act_n - fc_n
    if abs(diff) < 1e-9:
        return {
            "wdoPillTxt": "\u2194 Neutro WDO",
            "wdoPillCls": "wdo-neutro",
            "actualTone": "flat",
            "wdoReason": f"Resultado em linha com o consenso ({act_s} vs {fc_s})",
        }

    above = diff > 0
    if is_unemp_or_claims or is_crude_stocks or is_br_inflation:
        econ_better = not above
    else:
        econ_better = above

    if economy_signal == "better":
        actual_tone = "pos"
    elif economy_signal == "worse":
        actual_tone = "neg"
    else:
        actual_tone = "pos" if econ_better else "neg"

    if "US" in c_up:
        if is_crude_stocks:
            wdo_up = above
            why = (
                "Estoque de petr\u00f3leo acima do consenso pressiona commodity"
                if wdo_up
                else "Queda nos estoques apoia petr\u00f3leo e moedas de commodities"
            )
        elif is_unemp_or_claims:
            wdo_up = not above
            why = (
                "Mercado de trabalho EUA mais apertado fortalece DXY/Treasuries"
                if wdo_up
                else "Mercado de trabalho EUA mais fraco alivia DXY/Treasuries"
            )
        else:
            wdo_up = above
            why = (
                "Dado dos EUA acima do consenso fortalece DXY/Treasuries"
                if wdo_up
                else "Dado dos EUA abaixo do consenso enfraquece DXY/Treasuries"
            )
    elif "BR" in c_up:
        if is_br_inflation:
            wdo_up = above
            why = (
                "Infla\u00e7\u00e3o local acima do consenso eleva pr\u00eamio na curva"
                if wdo_up
                else "Infla\u00e7\u00e3o local abaixo do consenso alivia curva dom\u00e9stica"
            )
        elif is_unemp_or_claims:
            wdo_up = above
            why = (
                "Desemprego local acima do consenso pesa sobre o BRL"
                if wdo_up
                else "Desemprego local abaixo do consenso apoia o BRL"
            )
        else:
            wdo_up = not above
            why = (
                "Atividade/externo local abaixo do consenso pesa sobre o BRL"
                if wdo_up
                else "Atividade/externo local acima do consenso fortalece o BRL"
            )
    else:
        if is_unemp_or_claims:
            wdo_up = above
            why = (
                "Desemprego externo acima do consenso enfraquece moeda par vs DXY"
                if wdo_up
                else "Desemprego externo abaixo do consenso apoia moeda par vs DXY"
            )
        else:
            wdo_up = not above
            why = (
                "Dado externo abaixo do consenso enfraquece moeda par / apoia DXY"
                if wdo_up
                else "Dado externo acima do consenso fortalece moeda par / commodities vs USD"
            )

    return {
        "wdoPillTxt": "\u25b2 Alta WDO" if wdo_up else "\u25bc Baixa WDO",
        "wdoPillCls": "wdo-alta" if wdo_up else "wdo-baixa",
        "actualTone": actual_tone,
        "wdoReason": f"{why} (Atual {act_s} vs Consenso {fc_s})",
    }


def _strip_tags(fragment: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", fragment or "")
    txt = _html.unescape(txt).replace("\xa0", " ")
    return re.sub(r"\s+", " ", txt).strip()


def fetch_investing_day(day_iso: str) -> list[dict[str, Any]]:
    try:
        from curl_cffi import requests as cffi_requests
    except Exception:
        return []

    url = "https://br.investing.com/economic-calendar/Service/getCalendarFilteredData"
    payload = [
        ("country[]", "32"),
        ("country[]", "5"),
        ("country[]", "72"),
        ("country[]", "17"),
        ("country[]", "22"),
        ("country[]", "4"),
        ("country[]", "35"),
        ("country[]", "37"),
        ("importance[]", "2"),
        ("importance[]", "3"),
        ("dateFrom", day_iso),
        ("dateTo", day_iso),
        ("timeZone", "12"),
        ("timeFilter", "timeOnly"),
        ("currentTab", "custom"),
        ("submitFilters", "1"),
        ("limit_from", "0"),
    ]
    headers = {
        "Accept": "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
        "Origin": "https://br.investing.com",
        "Referer": "https://br.investing.com/economic-calendar/",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
    }
    try:
        resp = cffi_requests.post(
            url,
            data=payload,
            headers=headers,
            impersonate="chrome",
            timeout=15,
        )
        if resp.status_code != 200:
            return []
        body = resp.json()
        rows_html = body.get("data") or ""
    except Exception:
        return []

    out: list[dict[str, Any]] = []
    tr_re = re.compile(r'<tr[^>]*id=["\x27]eventRowId_\d+["\x27][^>]*>(.*?)</tr>', re.S | re.I)
    for m_tr in tr_re.finditer(rows_html):
        tr_inner = m_tr.group(1)
        m_time = re.search(r'<td[^>]*class=["\x27][^"\x27]*\btime\b[^"\x27]*["\x27][^>]*>(.*?)</td>', tr_inner, flags=re.S | re.I)
        t_str = _strip_tags(m_time.group(1)) if m_time else "--:--"
        if not re.match(r"^\d{1,2}:\d{2}$", t_str):
            t_str = "Dia todo"

        m_cur = re.search(r'<td[^>]*class=["\x27][^"\x27]*\bflagCur\b[^"\x27]*["\x27][^>]*>(.*?)</td>', tr_inner, flags=re.S | re.I)
        cur_html = m_cur.group(1) if m_cur else ""
        cur_txt = _strip_tags(cur_html).upper()
        cur_m = re.search(r"\b(BRL|USD|EUR|GBP|JPY|CNY|AUD|CHF|CAD)\b", cur_txt)
        cur_code = cur_m.group(1) if cur_m else "USD"
        country_lbl = COUNTRY_NORM.get(cur_code, cur_code)

        m_flag_title = re.search(r'title=["\x27]([^"\x27]+)["\x27]', cur_html)
        flag_country = _html.unescape(m_flag_title.group(1)).strip() if m_flag_title else ""
        sub_pt = EURO_SUBCOUNTRY_PT.get(flag_country, "") if cur_code == "EUR" else ""

        m_sent = re.search(r'<td[^>]*class=["\x27][^"\x27]*\bsentiment\b[^"\x27]*["\x27][^>]*>(.*?)</td>', tr_inner, flags=re.S | re.I)
        sent_full = m_sent.group(0) if m_sent else ""
        bulls = len(re.findall(r"grayFullBullishIcon", sent_full, flags=re.I))
        if bulls == 0:
            if "bull3" in sent_full:
                bulls = 3
            elif "bull2" in sent_full:
                bulls = 2
        imp = "high" if bulls >= 3 else ("medium" if bulls == 2 else "low")
        if imp == "low" and cur_code != "BRL":
            continue

        m_ev = re.search(r'<td[^>]*class=["\x27][^"\x27]*\bevent\b[^"\x27]*["\x27][^>]*>(.*?)</td>', tr_inner, flags=re.S | re.I)
        raw_title = _strip_tags(m_ev.group(1)) if m_ev else ""
        if not raw_title or NOISE_RE.search(raw_title):
            continue
        title = normalize_ptbr_title(raw_title, sub_pt)

        m_act = re.search(r'<td([^>]*class=["\x27][^"\x27]*\bact\b[^"\x27]*["\x27][^>]*)>(.*?)</td>', tr_inner, flags=re.S | re.I)
        act_attrs = m_act.group(1) if m_act else ""
        act_val = _strip_tags(m_act.group(2)) if m_act else ""
        econ_sig = ""
        if "greenFont" in act_attrs:
            econ_sig = "better"
        elif "redFont" in act_attrs:
            econ_sig = "worse"

        m_fc = re.search(r'<td[^>]*class=["\x27][^"\x27]*\bfore\b[^"\x27]*["\x27][^>]*>(.*?)</td>', tr_inner, flags=re.S | re.I)
        fc_val = _strip_tags(m_fc.group(1)) if m_fc else ""

        m_prev = re.search(r'<td[^>]*class=["\x27][^"\x27]*\bprev\b[^"\x27]*["\x27][^>]*>(.*?)</td>', tr_inner, flags=re.S | re.I)
        prev_val = _strip_tags(m_prev.group(1)) if m_prev else ""

        wdo = compute_wdo_result(country_lbl, title, act_val, fc_val, prev_val, econ_sig)
        out.append({
            "date": day_iso,
            "time": t_str,
            "country": country_lbl,
            "impact": "medium" if imp == "low" else imp,
            "title": title,
            "actual": act_val,
            "forecast": fc_val,
            "prev": prev_val,
            "economySignal": econ_sig,
            "source": "Investing.com",
            **wdo,
        })
    return out


def fetch_fxstreet_day(day_iso: str) -> list[dict[str, Any]]:
    d0 = datetime.date.fromisoformat(day_iso)
    d1 = d0 + datetime.timedelta(days=1)
    start_utc = f"{d0.isoformat()}T03:00:00Z"
    end_utc = f"{d1.isoformat()}T02:59:59Z"
    url = f"https://calendar-api.fxstreet.com/pt/api/v1/eventDates/{start_utc}/{end_utc}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "application/json",
            "Origin": "https://www.fxstreet.com",
            "Referer": "https://www.fxstreet.com/",
        },
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=15, context=ctx) as resp:
            arr = json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception:
        return []
    if not isinstance(arr, list):
        return []

    out: list[dict[str, Any]] = []
    allowed_cc = {"BR", "US", "EMU", "DE", "FR", "UK", "GB", "JP", "CN"}
    for ev in arr:
        if not isinstance(ev, dict):
            continue
        cc = str(ev.get("countryCode") or "").upper()
        if cc not in allowed_cc:
            continue
        vol = str(ev.get("volatility") or "").upper()
        if cc != "BR" and vol not in ("HIGH", "MEDIUM"):
            continue
        raw_name = str(ev.get("name") or "").strip()
        if not raw_name or NOISE_RE.search(raw_name):
            continue
        raw_dt = str(ev.get("dateUtc") or "")
        try:
            dt_utc = datetime.datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
            dt_brt = dt_utc.astimezone(BRT)
            if dt_brt.date().isoformat() != day_iso:
                continue
            t_str = dt_brt.strftime("%H:%M")
        except Exception:
            continue

        sub_pt = EURO_SUBCOUNTRY_PT.get(cc, "")
        country_lbl = COUNTRY_NORM.get(cc, cc)
        title = normalize_ptbr_title(raw_name, sub_pt)
        unit = ev.get("unit") or ""
        pot = ev.get("potency") or ""
        act_val = fmt_br_num(ev.get("actual"), unit, pot) if ev.get("actual") is not None else ""
        fc_val = fmt_br_num(ev.get("consensus"), unit, pot) if ev.get("consensus") is not None else ""
        prev_val = fmt_br_num(ev.get("previous"), unit, pot) if ev.get("previous") is not None else ""
        better = ev.get("isBetterThanExpected")
        econ_sig = "better" if better is True else ("worse" if better is False else "")
        imp = "high" if vol == "HIGH" else "medium"
        wdo = compute_wdo_result(country_lbl, title, act_val, fc_val, prev_val, econ_sig)
        out.append({
            "date": day_iso,
            "time": t_str,
            "country": country_lbl,
            "impact": imp,
            "title": title,
            "actual": act_val,
            "forecast": fc_val,
            "prev": prev_val,
            "economySignal": econ_sig,
            "source": "FXStreet",
            **wdo,
        })
    return out


def fetch_tradingview_day(day_iso: str) -> list[dict[str, Any]]:
    d0 = datetime.date.fromisoformat(day_iso)
    d1 = d0 + datetime.timedelta(days=1)
    url = (
        "https://economic-calendar.tradingview.com/events"
        f"?from={d0.isoformat()}T03:00:00.000Z"
        f"&to={d1.isoformat()}T02:59:59.000Z"
        "&countries=BR,US,EU,DE,FR,GB,JP,CN"
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "application/json",
            "Origin": "https://www.tradingview.com",
            "Referer": "https://www.tradingview.com/",
        },
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=15, context=ctx) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception:
        return []

    rows = payload.get("result") if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        return []

    out: list[dict[str, Any]] = []
    for ev in rows:
        if not isinstance(ev, dict):
            continue
        cc = str(ev.get("country") or "").upper()
        imp_num = ev.get("importance", -1)
        if cc != "BR" and (not isinstance(imp_num, (int, float)) or imp_num < 0):
            continue
        raw_title = str(ev.get("title") or "").strip()
        if not raw_title or NOISE_RE.search(raw_title):
            continue
        raw_dt = str(ev.get("date") or "")
        try:
            dt_utc = datetime.datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
            dt_brt = dt_utc.astimezone(BRT)
            if dt_brt.date().isoformat() != day_iso:
                continue
            t_str = dt_brt.strftime("%H:%M")
        except Exception:
            continue

        sub_pt = EURO_SUBCOUNTRY_PT.get(cc, "")
        country_lbl = COUNTRY_NORM.get(cc, cc)
        title = normalize_ptbr_title(raw_title, sub_pt)
        unit = str(ev.get("unit") or "")
        scale = str(ev.get("scale") or "")
        act_val = fmt_br_num(ev.get("actual"), unit, scale) if ev.get("actual") is not None else ""
        fc_val = fmt_br_num(ev.get("forecast"), unit, scale) if ev.get("forecast") is not None else ""
        prev_val = fmt_br_num(ev.get("previous"), unit, scale) if ev.get("previous") is not None else ""
        imp = "high" if imp_num >= 1 else "medium"
        wdo = compute_wdo_result(country_lbl, title, act_val, fc_val, prev_val, "")
        out.append({
            "date": day_iso,
            "time": t_str,
            "country": country_lbl,
            "impact": imp,
            "title": title,
            "actual": act_val,
            "forecast": fc_val,
            "prev": prev_val,
            "economySignal": "",
            "source": "TradingView",
            **wdo,
        })
    return out


def fetch_day_events_merged(day_iso: str) -> tuple[list[dict[str, Any]], str]:
    inv = fetch_investing_day(day_iso)
    fxs = fetch_fxstreet_day(day_iso)
    tv = fetch_tradingview_day(day_iso)

    primary_src = "Investing.com" if len(inv) >= 4 else ("FXStreet + TradingView" if fxs else "TradingView")
    merged: dict[tuple[str, str, str], dict[str, Any]] = {}

    for pool in (inv, fxs, tv):
        for ev in pool:
            sub_tag = ""
            m_sub = re.search(r"\((Alemanha|Fran\u00e7a|It\u00e1lia|Espanha)\)", ev["title"], flags=re.I)
            if m_sub:
                sub_tag = m_sub.group(1).lower()
            key = (ev["time"], ev["country"] + ":" + sub_tag, indicator_family(ev["title"]))
            if key not in merged:
                merged[key] = dict(ev)
            else:
                cur = merged[key]
                if not cur.get("actual") and ev.get("actual"):
                    cur["actual"] = ev["actual"]
                if not cur.get("forecast") and ev.get("forecast"):
                    cur["forecast"] = ev["forecast"]
                if not cur.get("prev") and ev.get("prev"):
                    cur["prev"] = ev["prev"]
                if not cur.get("economySignal") and ev.get("economySignal"):
                    cur["economySignal"] = ev["economySignal"]
                if cur.get("impact") != "high" and ev.get("impact") == "high":
                    cur["impact"] = "high"
                cur.update(
                    compute_wdo_result(
                        cur["country"],
                        cur["title"],
                        cur.get("actual", ""),
                        cur.get("forecast", ""),
                        cur.get("prev", ""),
                        cur.get("economySignal", ""),
                    )
                )

    imp_rank = {"high": 0, "medium": 1, "low": 2}
    events = sorted(
        merged.values(),
        key=lambda e: (
            "99:99" if e["time"] == "Dia todo" else e["time"],
            imp_rank.get(e["impact"], 9),
            e["country"],
            e["title"],
        ),
    )
    return events, primary_src


def extract_parte3_events_from_html(html_text: str) -> list[dict[str, Any]]:
    if not html_text:
        return []
    pos = -1
    for m in re.finditer(r"Indicador\s*/\s*Evento", html_text, flags=re.I):
        pos = m.start()
        break
    if pos == -1:
        return []
    tbody_m = re.search(r"<tbody[^>]*>(.*?)</tbody>", html_text[pos:], flags=re.S | re.I)
    if not tbody_m:
        return []

    out: list[dict[str, Any]] = []
    for tr_m in re.finditer(r"<tr[^>]*>(.*?)</tr>", tbody_m.group(1), flags=re.S | re.I):
        tds = re.findall(r"<td[^>]*>(.*?)</td>", tr_m.group(1), flags=re.S | re.I)
        if len(tds) < 7:
            continue
        t_str = _strip_tags(tds[0])
        c_raw = _strip_tags(tds[1]).upper()
        c_code = c_raw.split()[0] if c_raw else "US"
        country_lbl = COUNTRY_NORM.get(c_code, c_raw or "US (USD)")
        stars = _strip_tags(tds[2])
        imp = "high" if stars.count("\u2605") >= 3 or "alta" in stars.lower() else "medium"
        title = normalize_ptbr_title(_strip_tags(tds[3]))
        prev_val = _strip_tags(tds[4])
        fc_val = _strip_tags(tds[5])
        if prev_val in ("-", "--", "\u2014"):
            prev_val = ""
        if fc_val in ("-", "--", "\u2014"):
            fc_val = ""
        pill_txt = _strip_tags(tds[6])
        out.append({
            "time": t_str,
            "country": country_lbl,
            "impact": imp,
            "title": title,
            "actual": "",
            "forecast": fc_val,
            "prev": prev_val,
            "d0BiasTxt": pill_txt,
        })
    return out


def prev_business_day(d: datetime.date) -> datetime.date:
    cur = d - datetime.timedelta(days=1)
    while cur.weekday() >= 5:
        cur -= datetime.timedelta(days=1)
    return cur


def build_cal_d1_document(
    today_date: datetime.date,
    prev_doc: dict[str, Any] | None = None,
    today_html_text: str = "",
) -> dict[str, Any]:
    prev_doc = prev_doc if isinstance(prev_doc, dict) else {}
    history: dict[str, list[dict[str, Any]]] = {}
    raw_hist = prev_doc.get("history")
    if isinstance(raw_hist, dict):
        for k, v in raw_hist.items():
            if isinstance(k, str) and isinstance(v, list):
                history[k] = v

    today_iso = today_date.isoformat()
    if today_html_text:
        p3_rows = extract_parte3_events_from_html(today_html_text)
        if p3_rows:
            history[today_iso] = p3_rows

    for k in sorted(history.keys())[:-12]:
        history.pop(k, None)

    d1_iso = prev_business_day(today_date).isoformat()
    live_pool, primary_src = fetch_day_events_merged(d1_iso)

    hist_rows = history.get(d1_iso) or []
    final_events: list[dict[str, Any]] = []

    if hist_rows:
        used_idx: set[int] = set()
        for h in hist_rows:
            h_fam = indicator_family(h.get("title", ""))
            h_cc = (h.get("country") or "")[:2]
            h_time = h.get("time") or ""
            best_i = -1
            for idx, lv in enumerate(live_pool):
                if idx in used_idx:
                    continue
                if lv["country"][:2] != h_cc:
                    continue
                if indicator_family(lv["title"]) == h_fam and (lv["time"] == h_time or h_fam != ""):
                    best_i = idx
                    break
            matched = live_pool[best_i] if best_i >= 0 else None
            if best_i >= 0:
                used_idx.add(best_i)

            act_v = (matched.get("actual") if matched else "") or h.get("actual", "")
            fc_v = (matched.get("forecast") if matched else "") or h.get("forecast", "")
            pr_v = (matched.get("prev") if matched else "") or h.get("prev", "")
            esig = (matched.get("economySignal") if matched else "") or ""
            wdo = compute_wdo_result(h["country"], h["title"], act_v, fc_v, pr_v, esig)
            final_events.append({
                "date": d1_iso,
                "time": h.get("time", "--:--"),
                "country": h["country"],
                "impact": h.get("impact", "medium"),
                "title": h["title"],
                "actual": act_v,
                "forecast": fc_v,
                "prev": pr_v,
                "economySignal": esig,
                "source": (matched.get("source") if matched else primary_src),
                **wdo,
            })
    else:
        final_events = live_pool

    now_brt = datetime.datetime.now(BRT).strftime("%Y-%m-%dT%H:%M:%S-03:00")
    return {
        "updatedAt": now_brt,
        "d1Date": d1_iso,
        "source": primary_src,
        "events": final_events,
        "history": history,
    }
def refresh_cal_d1_results(out_path: Path) -> None:
    try:
        cal_d1_path = out_path.parent / "cal_d1.json"
        prev_doc: dict[str, Any] = {}
        if cal_d1_path.exists():
            try:
                prev_doc = json.loads(cal_d1_path.read_text(encoding="utf-8"))
            except Exception:
                prev_doc = {}
        today_brt = datetime.datetime.now(BRT).date()
        doc = build_cal_d1_document(today_brt, prev_doc=prev_doc, today_html_text="")
        cal_d1_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[OK] cal_d1.json atualizado ({doc.get('d1Date')}: {len(doc.get('events', []))} eventos | fonte={doc.get('source')})")
    except Exception as exc:
        print(f"[WARN] refresh_cal_d1_results falhou: {exc}")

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
    """Executa coleta completa do Macro Brasil salvando em storage/macro.json."""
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
