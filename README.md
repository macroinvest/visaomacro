# Visão Macro — Macro Brasil, Macro EUA, Boletim & Operacional WDOFUT

Portal publicado diretamente no **GitHub Pages**:
- **URL ao vivo**: https://renatonogueirabatera-png.github.io/macro-brasil/

## Módulos incluídos
1. **Macro Brasil**: IPCA, IPCA-15, IGP-M (BCB SGS e IBGE SIDRA), Selic/CDI, Boletim Focus (BCB Olinda), Curva DI1 futuro (TradingView), Atividade, Fiscal, PTAX (BCB SGS/Olinda com respaldo Investing.com), Calendário (TradingView / Investing.com / IBGE) e Explorar Base 100 (`SGS 11` / `SGS 12`).
2. **Macro EUA**: Core PCE & PCE (U.S. BEA direto), CPI & Core CPI, PPI (`m/m` e `12m`), Fed Funds (EFFR + faixa FOMC) e SOFR (NY Fed), Expectativas TIPS/Breakeven e Curva US Treasuries `1M`–`30Y` (U.S. Treasury), **JOLTS**, **Pedidos Iniciais por Seguro-Desemprego (U.S. DOL)**, **Payroll**, **Taxa de Desemprego**, **Ganho Médio por Hora (`m/m`, `12m` e `US$/h` · U.S. BLS)**, **Livro Bege oficial do Federal Reserve**, **Estoque de Petróleo (U.S. EIA + Cushing + API)**, Fiscal EUA (U.S. Treasury Fiscal Data + BEA), DXY, VIX e S&P 500 (Investing.com + TradingView), Calendário EUA (TradingView + Investing.com) e Explorar Base 100 (`ACT/360`).
3. **Boletim Macro**: edições diárias e acervo pesquisável (Cronologia + Análise Macro & Política por região).
4. **Operacional WDOFUT**: módulo restrito unificado com **Painel de Abertura** (cotações + 5 pilares táticos), **Calendário Econômico** do boletim (`BRT`) e **Estudo Técnico & Mapa Gráfico WDOFUT**, protegido por chave independente (`K_op`).

## Segurança & Atualização Automática
- O portal exige **login e senha** desde a entrada (`PBKDF2-HMAC-SHA256`, 260.000 iterações).
- O acesso a cada uma das 4 abas é controlado por **caixas de seleção** por usuário.
- Todos os boletins e dados operacionais em `data/boletins/` são criptografados com **AES-256-GCM** usando chaves independentes (`K_index`, `K_boletim`, `K_op`): usuários sem a aba marcada matematicamente não recebem a chave correspondente.
- O workflow `.github/workflows/collect.yml` atualiza automaticamente `data/macro.json` e `data/macro_eua.json` de hora em hora via **GitHub Actions**.
- Novos boletins e alterações de usuários/permissões são publicados pelo painel Admin local (`http://localhost:8780/` → **Publicar no GitHub Pages**) ou via `Publicar-GitHub.bat`.
