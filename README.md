# MacroBrasil Portal — Painéis Macro BR/EUA, Boletim & Operacional

Portal publicado diretamente no **GitHub Pages**:
- **URL ao vivo**: https://renatonogueirabatera-png.github.io/macro-brasil/

## Módulos incluídos
1. **Macro Brasil**: IPCA, IPCA-15, IGP-M, Selic/CDI, Boletim Focus, Curva DI1 futuro B3, Atividade, Fiscal, PTAX, Calendário e Explorar Base 100 (`SGS 11` / `SGS 12`).
2. **Macro EUA**: Core PCE & PCE, CPI & Core CPI, PPI (`m/m` e `12m`), Fed Funds (EFFR + faixa FOMC), SOFR, Expectativas TIPS/Breakeven, Curva US Treasuries (`1M` a `30Y`), **JOLTS**, **Pedidos Iniciais por Seguro-Desemprego (semanal + média 4 semanas)**, **Payroll**, **Taxa de Desemprego**, **Ganho Médio por Hora (`m/m`, `12m` e `US$/h`)**, **Livro Bege do Federal Reserve**, **Estoque de Petróleo (EIA + Cushing + API)**, Fiscal EUA, DXY, VIX, Calendário EUA e Explorar Base 100 (`ACT/360`).
3. **Boletim Macro**: edições diárias e acervo pesquisável (Cronologia + Análise Macro & Política).
4. **Calendário do Boletim**: agenda tática diária em horário de Brasília separada em aba própria.
5. **Operacional WDOFUT**: módulo restrito por criptografia independente (`K_op`).

## Segurança & Atualização Automática
- O portal exige **login e senha** desde a entrada (`PBKDF2-HMAC-SHA256`, 260.000 iterações).
- Todos os boletins e dados operacionais em `data/boletins/` são criptografados com **AES-256-GCM** usando duas chaves independentes (`K_macro` e `K_op`): usuários com perfil `macro` matematicamente não recebem a chave `K_op`.
- O workflow `.github/workflows/collect.yml` atualiza automaticamente `data/macro.json` e `data/macro_eua.json` de hora em hora via **GitHub Actions**.
- Novos boletins e alterações de usuários são publicados pelo painel Admin local (`http://localhost:8780/` → **Publicar no GitHub Pages**) ou via `Publicar-GitHub.bat`.
