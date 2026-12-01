import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { ROTULO_UNIDADE, type Unidade } from "@/lib/modulos/financeiro/akf/comunicacao";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { emCentavos } from "@/lib/modulos/financeiro/recebiveis/carteira";
import { hojeEmCuiaba } from "@/lib/nucleo/fila";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { PORTADOR_AKF } from "@/supabase/functions/_shared/akf";
import { SeletorProrrogacao, type TituloNaAkf } from "./seletor";

export const metadata: Metadata = { title: "Solicitar prorrogação à AKF" };

const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const doc = (t: { documento: string; parcela: string }) => `${t.documento}${t.parcela !== "1" ? `/${t.parcela}` : ""}`;

/** Títulos inteiros na AKF (cedido ou 998) em aberto e partes antecipadas ativas de títulos que não estão inteiros na AKF. */
async function lerTitulosNaAkf(supabase: SupabaseClient, unidade: Unidade | null): Promise<TituloNaAkf[]> {
  let inteiros = supabase.from("rec_vw_titulos").select("id, contraparte_id, documento, parcela, vencimento, valor, unidade")
    .neq("faixa", "encerrado").or(`cedido.eq.true,cod_portador.eq.${PORTADOR_AKF}`).order("vencimento").order("documento").limit(1000);
  if (unidade) inteiros = inteiros.eq("unidade", unidade);
  const [{ data: ts, error }, { data: partes, error: erroPartes }] = await Promise.all([
    inteiros,
    supabase.from("akf_desdobramentos").select("id, titulo_id, valor, vencimento").eq("status", "ativo").limit(1000),
  ]);
  if (error || erroPartes) throw new Error(`Falha ao ler os títulos na AKF: ${(error ?? erroPartes)?.message}`);
  const idsInteiros = new Set((ts ?? []).map((t) => t.id as string));
  const idsPartes = [...new Set((partes ?? []).map((p) => p.titulo_id as string).filter((id) => !idsInteiros.has(id)))];
  let dosPartes = idsPartes.length
    ? supabase.from("rec_vw_titulos").select("id, contraparte_id, documento, parcela, vencimento, valor, unidade").neq("faixa", "encerrado").in("id", idsPartes.slice(0, 500))
    : null;
  if (dosPartes && unidade) dosPartes = dosPartes.eq("unidade", unidade);
  const { data: tp } = dosPartes ? await dosPartes : { data: [] };
  const titulosDasPartes = new Map((tp ?? []).map((t) => [t.id as string, t]));

  const idsTodos = [...idsInteiros, ...titulosDasPartes.keys()];
  const clientes = [...new Set([...(ts ?? []), ...(tp ?? [])].map((t) => t.contraparte_id as string))];
  const [{ data: cs }, { data: abertas }] = await Promise.all([
    clientes.length ? supabase.from("contrapartes").select("id, nome").in("id", clientes.slice(0, 500)) : Promise.resolve({ data: [] }),
    idsTodos.length ? supabase.from("akf_vw_titulos_em_operacao").select("titulo_id, parte_id, operacao_id, numero").eq("tipo", "prorrogacao").in("titulo_id", idsTodos.slice(0, 500)) : Promise.resolve({ data: [] }),
  ]);
  const nome = new Map((cs ?? []).map((c) => [c.id as string, c.nome as string]));
  const aberta = new Map((abertas ?? []).map((a) => [`${a.titulo_id}|${a.parte_id ?? ""}`, { id: a.operacao_id as string, numero: Number(a.numero) }]));
  const linha = (t: Record<string, unknown>, parte: Record<string, unknown> | null): TituloNaAkf => ({
    chave: `${t.id}|${parte?.id ?? ""}`, tituloId: t.id as string, parteId: (parte?.id as string | undefined) ?? null,
    documento: doc(t as { documento: string; parcela: string }), cliente: nome.get(t.contraparte_id as string) ?? "—", clienteId: t.contraparte_id as string,
    unidade: t.unidade === "contagem" ? "contagem" : "matriz", vencimento: (parte?.vencimento ?? t.vencimento) as string,
    valorCentavos: emCentavos((parte?.valor ?? t.valor) as number | string), aberta: aberta.get(`${t.id}|${parte?.id ?? ""}`) ?? null,
  });
  const lista = [
    ...(ts ?? []).map((t) => linha(t, null)),
    ...(partes ?? []).filter((p) => titulosDasPartes.has(p.titulo_id as string)).map((p) => linha(titulosDasPartes.get(p.titulo_id as string)!, p)),
  ];
  return lista.sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.documento.localeCompare(b.documento));
}

export default async function PaginaProrrogar({ searchParams }: PageProps<"/financeiro/akf/prorrogar">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === "financeiro.akf");
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro", "operador")) notFound();

  const unidadePedida = primeiro((await searchParams).unidade);
  const unidade: Unidade | null = unidadePedida === "matriz" || unidadePedida === "contagem" ? unidadePedida : null;
  const supabase = await criarClienteServidor();
  const titulos = await lerTitulosNaAkf(supabase, unidade);
  const href = (u: Unidade | null) => `${ROTA_AKF}/prorrogar${u ? `?unidade=${u}` : ""}`;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href={`${ROTA_AKF}/comunicacoes`} />}><ArrowLeft /> Comunicações</Button>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Solicitar prorrogação à AKF</h1>
        <p className="text-sm text-muted-foreground">
          Só títulos que estão na AKF (inteiros ou a parte antecipada). Marque, informe o novo vencimento (um para todos ou por título) e o motivo. Uma
          unidade por solicitação. O e-mail pede a confirmação e os eventuais encargos: o Neo Admin não calcula custas. O vencimento no Neo Admin só muda
          quando o Consistem for atualizado.
        </p>
      </div>
      <nav aria-label="Unidade" className="flex flex-wrap gap-px overflow-hidden rounded-[3px] border border-grade bg-grade sm:w-fit">
        {([null, "matriz", "contagem"] as (Unidade | null)[]).map((u) => (
          <Link key={u ?? "todas"} href={href(u)} aria-current={u === unidade ? "page" : undefined} className={`min-w-44 px-4 py-2 text-[13px] ${u === unidade ? "border-b-2 border-marca bg-white font-bold" : "bg-cabecalho hover:bg-white"}`}>
            {u ? ROTULO_UNIDADE[u] : "Todas as unidades"}
          </Link>
        ))}
      </nav>
      {titulos.length === 0
        ? <p className="rounded-[3px] border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum título na AKF.</p>
        : <SeletorProrrogacao key={`${unidade}-${titulos.length}`} titulos={titulos} hoje={hojeEmCuiaba()} />}
    </div>
  );
}
