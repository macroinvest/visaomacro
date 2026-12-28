"""Calendario oficial de pregao da B3 (PUMA Trading System).

Regras oficiais da B3 (sem sessao de negociacao):
- Sabados e domingos
- Feriados nacionais fixos: 01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12
- Feriados nacionais moveis: Segunda e Terca de Carnaval, Sexta-feira Santa, Corpus Christi
- Regras especiais de fim de ano da B3:
  * 24/12 (Vespera de Natal): sem sessao de negociacao
  * Ultimo dia util do ano (31/12 se seg-sex; 30/12 se 31/12 sab; 29/12 se 31/12 dom): sem pregao
- Feriados municipais/estaduais de SP (25/01 e 09/07) TEM pregao normal.
- Quarta-feira de Cinzas TEM pregao em horario especial (abertura 13h BRT).
"""

from __future__ import annotations

import argparse
import os
from datetime import date, datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
    _BRT = ZoneInfo("America/Sao_Paulo")
except Exception:
    _BRT = timezone(timedelta(hours=-3))

# Excecoes extraordinarias futuras anunciadas pela B3 (YYYY-MM-DD -> motivo)
B3_EXTRA_CLOSED: dict[str, str] = {}
B3_EXTRA_OPEN: set[str] = set()

_WEEKDAYS_PT = (
    "segunda-feira",
    "terca-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sabado",
    "domingo",
)


def easter_sunday(year: int) -> date:
    """Algoritmo gregoriano anonimo para o Domingo de Pascoa."""
    a = year % 19
    b = year // 100
    c = year % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return date(year, month, day)


def b3_non_trading_holidays(year: int) -> dict[date, str]:
    """Retorna mapa {date: motivo} de todos os feriados/fechamentos da B3 no ano."""
    easter = easter_sunday(year)
    holidays: dict[date, str] = {
        date(year, 1, 1): "Confraternizacao Universal",
        easter - timedelta(days=48): "Carnaval (segunda-feira)",
        easter - timedelta(days=47): "Carnaval (terca-feira)",
        easter - timedelta(days=2): "Sexta-feira Santa (Paixao de Cristo)",
        date(year, 4, 21): "Tiradentes",
        date(year, 5, 1): "Dia do Trabalho",
        easter + timedelta(days=60): "Corpus Christi",
        date(year, 9, 7): "Independencia do Brasil",
        date(year, 10, 12): "Nossa Senhora Aparecida",
        date(year, 11, 2): "Finados",
        date(year, 11, 15): "Proclamacao da Republica",
        date(year, 11, 20): "Dia Nacional de Zumbi e da Consciencia Negra",
        date(year, 12, 24): "Vespera de Natal (sem pregao na B3)",
        date(year, 12, 25): "Natal",
    }

    dec31 = date(year, 12, 31)
    if dec31.weekday() == 5:
        last_bday = date(year, 12, 30)
    elif dec31.weekday() == 6:
        last_bday = date(year, 12, 29)
    else:
        last_bday = dec31
    holidays[last_bday] = "Vespera de Ano-Novo / Ultimo dia util do ano (sem pregao na B3)"

    for iso_d, reason in B3_EXTRA_CLOSED.items():
        d = date.fromisoformat(iso_d)
        if d.year == year:
            holidays[d] = reason

    for iso_d in B3_EXTRA_OPEN:
        d = date.fromisoformat(iso_d)
        holidays.pop(d, None)

    return dict(sorted(holidays.items()))


def is_b3_trading_day(target: date) -> tuple[bool, str]:
    """Retorna (tem_pregao, motivo) conforme calendario oficial da B3."""
    if target.isoformat() in B3_EXTRA_OPEN:
        return True, "Pregao extraordinario B3"
    if target.weekday() >= 5:
        return False, f"Fim de semana ({_WEEKDAYS_PT[target.weekday()]})"
    holidays = b3_non_trading_holidays(target.year)
    if target in holidays:
        return False, holidays[target]
    ash_wednesday = easter_sunday(target.year) - timedelta(days=46)
    if target == ash_wednesday:
        return True, "Pregao especial B3 (Quarta-feira de Cinzas, abertura 13h BRT)"
    return True, "Pregao normal na B3"


def today_brt() -> date:
    return datetime.now(_BRT).date()


def main() -> int:
    parser = argparse.ArgumentParser(description="Verifica se ha pregao na B3.")
    parser.add_argument("--date", default="", help="Data YYYY-MM-DD (padrao: hoje BRT)")
    parser.add_argument("--year", type=int, default=0, help="Lista feriados sem pregao do ano")
    parser.add_argument("--github-output", action="store_true", help="Grava outputs em GITHUB_OUTPUT")
    args = parser.parse_args()

    if args.year:
        holidays = b3_non_trading_holidays(args.year)
        wk = [(d, r) for d, r in holidays.items() if d.weekday() < 5]
        print(f"=== B3 {args.year}: {len(wk)} dias uteis sem pregao ===")
        for d, r in wk:
            print(f"  {d.isoformat()} ({_WEEKDAYS_PT[d.weekday()]}): {r}")
        return 0

    target = date.fromisoformat(args.date) if args.date else today_brt()
    has_trading, reason = is_b3_trading_day(target)

    force = os.environ.get("FORCE_HOLIDAY", "").strip().lower() in ("1", "true", "yes")
    publish_only = os.environ.get("PUBLISH_ONLY_DATE", "").strip()

    if publish_only:
        run_boletim = True
        final_reason = f"Republicacao custo zero ({publish_only})"
    elif force:
        run_boletim = True
        final_reason = f"Forcado manualmente ({reason})"
    else:
        run_boletim = has_trading
        final_reason = reason

    wd_name = _WEEKDAYS_PT[target.weekday()]
    tag = "PREGAO LIBERADO" if run_boletim else "SEM PREGAO - PULANDO (CUSTO ZERO)"
    print(f"[B3] {target.isoformat()} ({wd_name}): {tag} | {final_reason}")

    if args.github_output:
        gh_out = os.environ.get("GITHUB_OUTPUT", "").strip()
        if gh_out:
            with open(gh_out, "a", encoding="utf-8") as fh:
                fh.write(f"has_trading={'true' if has_trading else 'false'}\n")
                fh.write(f"run_boletim={'true' if run_boletim else 'false'}\n")
                fh.write(f"reason={final_reason}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
