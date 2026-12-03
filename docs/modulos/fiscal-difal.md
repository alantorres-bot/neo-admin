# Fiscal > DIFAL: base tributária (Central de Inteligência Tributária)

Planejamento: `docs/planejamento-central-inteligencia-tributaria.md`.
Fase 0: `docs/fase-0-*.md`, com o painel em `docs/fase-0-painel-pendencias.md`.

**Esta especificação cobre só a Fase 1:** base tributária, motor e cálculo com snapshot.

## Decisões registradas

| Código | Decisão | Aprovada por | Data | Observação |
|---|---|---|---|---|
| **D-1** | **O Neo Admin é o dono dos parâmetros tributários e do motor de DIFAL.** A Vigilância Fiscal será **consumidora** dos parâmetros validados, por API versionada (fase futura; nada muda nela agora). O **Consistem** é a fonte operacional das NF-e de saída e dos XMLs autorizados. A **validação tributária é exclusiva do contador autorizado** (papel `contador` em `fis_membros`), com evidência documental ou fonte oficial. A **GNRE** começa como fluxo assistido, sem emissão automática nem certificado instalado | Alan | 02/12/2026 | Autoriza só a implantação estrutural da Fase 1 no Neo Admin. **Não autoriza** mudar a Vigilância, publicar, executar em produção nem validar parâmetro automaticamente |

Decisões ainda abertas (D-2 a D-11): `docs/fase-0-pendencias-e-decisoes.md` §3.

## Banco (migration 0208)

| Objeto | Para quê |
|---|---|
| `fis_trib_ufs` | As 27 UFs (nome e código IBGE). Nenhum dado tributário é carregado |
| `fis_trib_fontes` | Lei, decreto, convênio, resolução, portaria, portal, parecer ou resposta do contador. **Imutável.** A `natureza` (normativa, administrativa, profissional, outro) é derivada do tipo; ninguém declara uma fonte "oficial". `documento_id` aponta a cópia em `fis_documentos` |
| `fis_trib_parametros` | Por UF e vigência: `aliquota_interna`, `fcp` (com `ncm_prefixo` opcional; o mais específico vence), `metodo_calculo` (M1, M2 ou M3) e `fcp_no_divisor`. Situações: `pesquisada`, `pendente`, `controvertida`, `validada`, `revogada` |
| `fis_trib_parametros_fontes` | Fontes de cada parâmetro (pesquisa ou validação), com quem vinculou. Imutável |
| `fis_difal_calculos` | Cada cálculo, com entrada normalizada, snapshot montado pelo banco, resultado, versão do motor e hash SHA-256. Imutável |

### Segurança: fronteira de confiança (revisão do PR #46, 02/12/2026)

| Risco | Proteção | Teste |
|---|---|---|
| Validar sem ser o contador, inclusive pelo service role ou com variável de sessão | O gatilho `fis_trib_parametros_regras` exige, em toda passagem para `validada`: usuário identificado (`auth.uid()`), `fis_papel_atual() = 'contador'` (cadastro em `fis_membros` e nível gestor no Fiscal), validado_por = o próprio usuário, fonte de validação com documento vinculada por ele e decisão gravada em `fis_decisoes` **na mesma transação**. Não existe mais variável de sessão que libere a validação | (1) a (4), "contador sem nível" |
| Escrita direta pelo service role ou outros papéis | INSERT, UPDATE, DELETE e TRUNCATE revogados de `anon`, `authenticated` e `service_role` (o service role ignora RLS, então RLS não o contém). Funções internas sem EXECUTE para ninguém; as do módulo só para `authenticated` | privilégios, (3) |
| Mudança em parâmetro validado | Valor, abrangência, vigência, origem e autoria nunca mudam, validado ou não. Só a situação muda, com decisão justificada. Validado só vai para `revogada` (revisor, contador ou admin), preservando quem validou, quando e com que evidência | (6), (7), revogação |
| Fonte trocada depois da validação | Fontes e vínculos imutáveis. A fonte usada, com tipo, natureza, documento e hash, fica gravada na decisão de validação | (8) |
| Vigências sobrepostas em validações concorrentes | Exclusion constraint `fis_trib_parametros_sem_sobreposicao` (UF, tipo, NCM, intervalo) só entre validados; vale entre transações simultâneas, porque a segunda espera e falha | (18) |
| Cálculo com snapshot ou resultado forjado | O banco seleciona os parâmetros pela operação (UF, NCM, data; o mais específico vence; empate é erro; nunca preenche lacuna), monta o snapshot com os registros reais e recalcula com a versão `difal-1` em SQL (`fis_difal_calcular`, espelho exato do motor TS). Só grava se o resultado do TS for **idêntico**. O snapshot enviado pelo cliente é ignorado. NF usa só parâmetros validados e nunca M2. O gatilho de inserção repete toda a conferência e o hash, então nem escrita direta grava cálculo inventado. `fis_difal_calculo_integro` reconfere depois | (9) a (17) |
| M3 sem regra de FCP no divisor | `fcp_no_divisor` é obrigatório no M3, no motor TS e no SQL. A ausência é erro, também em simulação. M1/M2 não o exigem e não o põem no snapshot | (16), testes TS |
| Reversão que apaga evidência | O script aborta se houver qualquer fonte, parâmetro, vínculo, cálculo ou decisão de parâmetro; as 27 UFs não impedem | (19), (20) |

**Limite conhecido:** o superusuário do Postgres pode desligar gatilhos. Isso está fora do alcance de qualquer migration e é
controlado pelo acesso ao projeto Supabase.

- **Reversão:** `docs/fase-1-preparacao/0208_reverter.sql`. Só roda sem dados além das UFs.

## Código (`lib/modulos/fiscal/difal/`)

| Arquivo | Papel |
|---|---|
| `motor.ts` | M1, M2 e M3 (fórmulas no cabeçalho do arquivo); conta exata e arredondamento meio para cima no fim; M2 recusado sobre NF emitida; M3 exige `fcpNoDivisor` explícito |
| `parametros.ts` | Parâmetro vigente (definitivo usa só validados), cálculo com parâmetros (sem validação completa, só simulação provisória) e snapshot local; `registroDoCalculo` envia só a operação e o resultado, porque o snapshot gravado é o do banco |
| `auditoria-nfe.ts`, `recuperacao.ts`, `sped-fluxo.ts` | Preparados para F3 e F6. Sem tela e sem tabela; **não estão em uso** |

## Testes

- `lib/modulos/fiscal/difal/*.test.ts`: motor com o exemplo de referência exato, parâmetros, auditoria, recuperação e SPED.
- `tests/db/fis-difal-parametros.test.ts`: privilégios, RLS, papéis e tentativas de contorno (1) a (20) da revisão do PR #46,
  ponta a ponta (banco → motor TS → recálculo no banco → gravação com hash) e reversão.
- O harness dos testes de banco carrega a extensão `btree_gist`, exigida pela exclusion constraint.

## Fora desta fase

Telas, carga de parâmetros reais, F2 (ingestão de NF-e), F3, F4 (simulador), F5, F6 e a API para a Vigilância.
